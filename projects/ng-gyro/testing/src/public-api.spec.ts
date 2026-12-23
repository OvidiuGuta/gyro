import { Component, DOCUMENT, inject, Injectable, PLATFORM_ID, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  defineAction,
  defineChannel,
  defineMutation,
  defineQuery,
  defineTag,
  injectAction,
  injectGyro,
  injectMutation,
  injectQuery,
  provideGyro,
  SKIP,
  type ChannelControls,
  type ChannelDefinition,
  type QueryOptions,
} from 'ng-gyro';
import * as testingApi from './public-api';
import {
  GyroTestingController,
  provideGyroTesting,
  stub,
  testDefinition,
  type TestChannel,
} from './public-api';

interface Item {
  readonly id: string;
  readonly name: string;
}

const itemTags = {
  all: defineTag('seam-items'),
  byId: defineTag((id: string) => `seam-item:${id}`),
};

describe('ng-gyro/testing entry point', () => {
  it('exports the testing harness API and removes the NG_GYRO_TESTING placeholder', () => {
    expect(testingApi.provideGyroTesting).toBeTypeOf('function');
    expect(testingApi.GyroTestingController).toBeTypeOf('function');
    expect(testingApi.stub).toBeTypeOf('function');
    expect(testingApi.stubError).toBeTypeOf('function');
    expect(testingApi.testDefinition).toBeTypeOf('function');
    expect('NG_GYRO_TESTING' in testingApi).toBe(false);
  });
});

describe('ng-gyro/testing seam integration', () => {
  it('deterministically drives Trailing Refetch races on both flush and error', async () => {
    const list = defineQuery({
      handler: (): Promise<Item[]> => Promise.reject(new Error('real handler must not run')),
      tags: [itemTags.all()],
    });

    TestBed.configureTestingModule({ providers: [provideGyroTesting()] });
    const controller = TestBed.inject(GyroTestingController);

    @Component({ selector: 'lib-seam-trailing-host', template: '' })
    class Host {
      readonly items = injectQuery(list);
      readonly gyro = injectGyro();
    }

    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const { items, gyro } = fixture.componentInstance;

    // 1. Invalidate while initial fetch is in-flight -> queued as Trailing Refetch, no duplicate call yet.
    const firstCall = controller.expectOne(list);
    gyro.invalidate(itemTags.all());
    controller.expectNone(list);

    // Flushing the first call delivers v1 and immediately triggers the Trailing Refetch (v2).
    firstCall.flush([{ id: '1', name: 'v1' }]);
    await vi.waitFor(() => expect(items.data()).toEqual([{ id: '1', name: 'v1' }]));
    expect(items.isLoading()).toBe(false);
    expect(items.isFetching()).toBe(true);

    const trailingCall = controller.expectOne(list);
    trailingCall.flush([{ id: '1', name: 'v2' }]);
    await vi.waitFor(() => expect(items.data()).toEqual([{ id: '1', name: 'v2' }]));
    expect(items.isFetching()).toBe(false);

    // 2. Invalidate while a refetch is in-flight and fail the first -> Trailing Refetch still fires and recovers.
    items.invalidate();
    const failingCall = controller.expectOne(list);
    gyro.invalidate(itemTags.all());
    controller.expectNone(list);

    failingCall.error(new Error('transient'));

    let recoveryCall: testingApi.TestCall<void, Item[]> | undefined;
    await vi.waitFor(() => {
      recoveryCall = controller.expectOne(list);
    });
    recoveryCall?.flush([{ id: '1', name: 'v3' }]);
    await vi.waitFor(() => expect(items.data()).toEqual([{ id: '1', name: 'v3' }]));
    expect(items.status()).toBe('success');
    expect(items.isFetching()).toBe(false);
    controller.verify();
  });

  it('handles overlapping out-of-order query args and action calls without stale overwrites', async () => {
    const byId = defineQuery({
      handler: (_id: string): Promise<Item> =>
        Promise.reject(new Error('real handler must not run')),
    });
    const runTask = defineAction({
      handler: (_label: string): Promise<string> =>
        Promise.reject(new Error('real handler must not run')),
    });

    TestBed.configureTestingModule({ providers: [provideGyroTesting()] });
    const controller = TestBed.inject(GyroTestingController);

    const selectedId = signal('1');

    @Component({ selector: 'lib-seam-out-of-order-host', template: '' })
    class Host {
      readonly detail = injectQuery(byId, selectedId);
      readonly runTask = injectAction(runTask);
    }

    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const { detail, runTask: action } = fixture.componentInstance;

    const call1 = controller.expectOne(byId, '1');
    selectedId.set('2');
    fixture.detectChanges();
    const call2 = controller.expectOne(byId, '2');

    // Flush #2 first, then #1 out of order: active view stays on #2, while #1 is cached.
    call2.flush({ id: '2', name: 'Two' });
    await vi.waitFor(() => expect(detail.data()).toEqual({ id: '2', name: 'Two' }));

    call1.flush({ id: '1', name: 'One' });
    await Promise.resolve();
    expect(detail.data()).toEqual({ id: '2', name: 'Two' });

    // Switching back to '1' serves cached data with no new pending call.
    selectedId.set('1');
    fixture.detectChanges();
    expect(detail.data()).toEqual({ id: '1', name: 'One' });
    controller.expectNone(byId);

    // Overlapping action calls settled out of order: latest call wins lastResult and status.
    const act1Promise = action.runAsync('first');
    const act2Promise = action.runAsync('second');
    const [act1, act2] = controller.match(runTask);

    act2.flush('SECOND');
    await expect(act2Promise).resolves.toBe('SECOND');
    expect(action.lastResult()).toBe('SECOND');
    expect(action.isPending()).toBe(true);

    const staleErr = new Error('stale action error');
    act1.error(staleErr);
    await expect(act1Promise).rejects.toBe(staleErr);
    expect(action.lastResult()).toBe('SECOND');
    expect(action.status()).toBe('success');
    expect(action.isPending()).toBe(false);
    controller.verify();
  });

  it('tracks deterministic loading, refetching, pending, and error states across query and action', async () => {
    const list = defineQuery({
      handler: (): Promise<Item[]> => Promise.reject(new Error('real handler must not run')),
    });
    const exportAll = defineAction({
      handler: (): Promise<number> => Promise.reject(new Error('real handler must not run')),
    });

    TestBed.configureTestingModule({ providers: [provideGyroTesting()] });
    const controller = TestBed.inject(GyroTestingController);

    @Component({ selector: 'lib-seam-states-host', template: '' })
    class Host {
      readonly items = injectQuery(list);
      readonly exportAll = injectAction(exportAll);
    }

    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const { items, exportAll: action } = fixture.componentInstance;

    // Initial load: isLoading and isFetching are both true.
    expect(items.status()).toBe('pending');
    expect(items.isLoading()).toBe(true);
    expect(items.isFetching()).toBe(true);

    controller.expectOne(list).flush([{ id: '1', name: 'Alpha' }]);
    await vi.waitFor(() => expect(items.status()).toBe('success'));
    expect(items.isLoading()).toBe(false);
    expect(items.isFetching()).toBe(false);

    // Refetch: isLoading stays false while isFetching is true and prior data remains visible.
    items.invalidate();
    expect(items.isLoading()).toBe(false);
    expect(items.isFetching()).toBe(true);
    expect(items.data()).toEqual([{ id: '1', name: 'Alpha' }]);

    const refetchErr = new Error('refetch failed');
    controller.expectOne(list).error(refetchErr);
    await vi.waitFor(() => expect(items.status()).toBe('error'));
    expect(items.error()).toBe(refetchErr);
    expect(items.isFetching()).toBe(false);

    // Action pending -> error -> retry -> success.
    const failPromise = action.runAsync();
    expect(action.isPending()).toBe(true);
    expect(action.status()).toBe('pending');
    const actErr = new Error('export failed');
    controller.expectOne(exportAll).error(actErr);
    await expect(failPromise).rejects.toBe(actErr);
    expect(action.isPending()).toBe(false);
    expect(action.status()).toBe('error');
    expect(action.error()).toBe(actErr);

    const okPromise = action.runAsync();
    controller.expectOne(exportAll).flush(7);
    await expect(okPromise).resolves.toBe(7);
    expect(action.status()).toBe('success');
    expect(action.lastResult()).toBe(7);
    controller.verify();
  });

  it('shares cache and deduplicates fetches and mutation invalidations across separate components', async () => {
    const list = defineQuery({
      handler: (): Promise<Item[]> => Promise.reject(new Error('real handler must not run')),
      tags: [itemTags.all()],
    });
    const rename = defineMutation({
      handler: (_args: { id: string; name: string }): Promise<Item> =>
        Promise.reject(new Error('real handler must not run')),
      invalidates: [itemTags.all()],
    });

    TestBed.configureTestingModule({ providers: [provideGyroTesting()] });
    const controller = TestBed.inject(GyroTestingController);

    @Component({ selector: 'lib-seam-list-a', template: '' })
    class ListA {
      readonly items = injectQuery(list);
    }

    @Component({ selector: 'lib-seam-list-b', template: '' })
    class ListB {
      readonly items = injectQuery(list);
    }

    @Component({ selector: 'lib-seam-editor', template: '' })
    class Editor {
      readonly rename = injectMutation(rename);
    }

    const fixtureA = TestBed.createComponent(ListA);
    const fixtureB = TestBed.createComponent(ListB);
    const fixtureEditor = TestBed.createComponent(Editor);
    fixtureA.detectChanges();
    fixtureB.detectChanges();
    fixtureEditor.detectChanges();

    // Two distinct components share one pending request and one cache entry.
    controller.expectOne(list).flush([{ id: '1', name: 'Initial' }]);
    await vi.waitFor(() =>
      expect(fixtureA.componentInstance.items.data()).toEqual([{ id: '1', name: 'Initial' }]),
    );
    expect(fixtureB.componentInstance.items.data()).toEqual([{ id: '1', name: 'Initial' }]);

    // Mutation in a third component invalidates the shared tag and triggers one refetch for both.
    const mutPromise = fixtureEditor.componentInstance.rename.mutateAsync({
      id: '1',
      name: 'Renamed',
    });
    controller.expectOne(rename, { id: '1', name: 'Renamed' }).flush({ id: '1', name: 'Renamed' });
    await mutPromise;

    controller.expectOne(list).flush([{ id: '1', name: 'Renamed' }]);
    await vi.waitFor(() =>
      expect(fixtureA.componentInstance.items.data()).toEqual([{ id: '1', name: 'Renamed' }]),
    );
    expect(fixtureB.componentInstance.items.data()).toEqual([{ id: '1', name: 'Renamed' }]);
    controller.verify();
  });

  it('ignores late settlement of an aborted call after injectGyro().reset()', async () => {
    const list = defineQuery({
      handler: (): Promise<Item[]> => Promise.reject(new Error('real handler must not run')),
    });

    TestBed.configureTestingModule({ providers: [provideGyroTesting()] });
    const controller = TestBed.inject(GyroTestingController);

    @Component({ selector: 'lib-seam-abort-late-host', template: '' })
    class Host {
      readonly items = injectQuery(list);
      readonly gyro = injectGyro();
    }

    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const { items, gyro } = fixture.componentInstance;

    const call = controller.expectOne(list);
    gyro.reset();
    expect(call.aborted).toBe(true);
    expect(call.signal.aborted).toBe(true);

    call.flush([{ id: '1', name: 'Stale after reset' }]);
    await Promise.resolve();
    expect(items.status()).toBe('idle');
    expect(items.data()).toBeUndefined();
    controller.verify();
  });

  it('handles Subscribable emissions, Subscribable errors, and async rejections in testDefinition()', async () => {
    const unsubscribe = vi.fn();
    const streamQuery = defineQuery({
      handler: () => ({
        subscribe: (observer: { next: (v: Item) => void }) => {
          queueMicrotask(() => observer.next({ id: '1', name: 'Streamed' }));
          return { unsubscribe };
        },
      }),
    });

    const streamErr = new Error('stream failed');
    const failingStream = defineMutation({
      handler: () => ({
        subscribe: (observer: { error: (e: unknown) => void }) => {
          queueMicrotask(() => observer.error(streamErr));
          return { unsubscribe: () => undefined };
        },
      }),
    });

    const asyncErr = new Error('async failed');
    const failingAction = defineAction({
      handler: async (): Promise<string> => {
        throw asyncErr;
      },
    });

    await expect(testDefinition(streamQuery).run()).resolves.toEqual({
      id: '1',
      name: 'Streamed',
    });
    expect(unsubscribe).toHaveBeenCalledTimes(1);
    await expect(testDefinition(failingStream).run()).rejects.toBe(streamErr);
    await expect(testDefinition(failingAction).run()).rejects.toBe(asyncErr);
  });
});

describe('optimistic mutations with provideGyroTesting and GyroTestingController', () => {
  it("shows a mutation's optimistic data while its call is pending, then flushed or failed with its refetch", async () => {
    const itemTag = defineTag<Item, [id: string]>((id) => `seam-optimistic-item:${id}`);
    const byId = defineQuery({
      handler: (_id: string): Promise<Item> =>
        Promise.reject(new Error('real handler must not run')),
      tags: (id) => [itemTag(id)],
    });
    const rename = defineMutation({
      handler: (_args: Item): Promise<Item> =>
        Promise.reject(new Error('real handler must not run')),
      optimistic: ({ id, name }, ctx) => ctx.update(itemTag(id), (item) => ({ ...item, name })),
    });

    TestBed.configureTestingModule({ providers: [provideGyroTesting()] });
    const controller = TestBed.inject(GyroTestingController);

    @Component({ selector: 'lib-seam-optimistic-host', template: '{{ item.data()?.name }}' })
    class Host {
      readonly item = injectQuery(byId, () => '1');
      readonly rename = injectMutation(rename);
    }

    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const { rename: ref } = fixture.componentInstance;
    const element: HTMLElement = fixture.nativeElement;
    const shown = () => {
      fixture.detectChanges();
      return element.textContent;
    };
    controller.expectOne(byId, '1').flush({ id: '1', name: 'Alpha' });
    await vi.waitFor(() => expect(shown()).toBe('Alpha'));

    ref.mutate({ id: '1', name: 'Beta' });
    expect(shown()).toBe('Beta');
    controller.expectNone(byId);
    const failure = new Error('Down');
    controller.expectOne(rename, { id: '1', name: 'Beta' }).error(failure);
    await vi.waitFor(() => expect(ref.error()).toBe(failure));
    expect(shown()).toBe('Alpha');
    controller.expectOne(byId, '1').flush({ id: '1', name: 'Alpha v2' });
    await vi.waitFor(() => expect(shown()).toBe('Alpha v2'));

    ref.mutate({ id: '1', name: 'Gamma' });
    controller.expectOne(rename).flush({ id: '1', name: 'Gamma' });
    await vi.waitFor(() => expect(ref.status()).toBe('success'));
    expect(shown()).toBe('Gamma');
    controller.expectOne(byId, '1').flush({ id: '1', name: 'Gamma v2' });
    await vi.waitFor(() => expect(shown()).toBe('Gamma v2'));
    controller.verify();
  });
});

describe('polling with provideGyroTesting and GyroTestingController under fake timers', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('drives polled queries deterministically with expectOne/flush, error recovery, reactive pollIntervalMs, and reset under fake timers', async () => {
    const list = defineQuery({
      handler: (): Promise<Item[]> => Promise.reject(new Error('real handler must not run')),
      pollIntervalMs: 1000,
    });
    const detail = defineQuery({
      handler: (_id: string): Promise<Item> =>
        Promise.reject(new Error('real handler must not run')),
    });

    TestBed.configureTestingModule({ providers: [provideGyroTesting()] });
    const controller = TestBed.inject(GyroTestingController);

    const detailInterval = signal<number | false>(500);
    const detailOptions: QueryOptions = { pollIntervalMs: detailInterval };

    @Component({ selector: 'lib-seam-poll-ctrl-host', template: '' })
    class Host {
      readonly items = injectQuery(list);
      readonly item = injectQuery(detail, () => '1', detailOptions);
      readonly gyro = injectGyro();
    }

    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const { items, item, gyro } = fixture.componentInstance;

    controller.expectOne(list).flush([{ id: '1', name: 'v1' }]);
    controller.expectOne(detail, '1').flush({ id: '1', name: 'd1' });
    await vi.advanceTimersByTimeAsync(0);
    expect(items.data()).toEqual([{ id: '1', name: 'v1' }]);
    expect(item.data()).toEqual({ id: '1', name: 'd1' });

    // Detail polls at 500ms; list has not polled yet.
    await vi.advanceTimersByTimeAsync(499);
    controller.expectNone(detail);
    controller.expectNone(list);

    await vi.advanceTimersByTimeAsync(1);
    controller.expectOne(detail, '1').flush({ id: '1', name: 'd2' });
    controller.expectNone(list);
    await vi.advanceTimersByTimeAsync(0);
    expect(item.data()).toEqual({ id: '1', name: 'd2' });

    // Disable detail polling via signal; at t=1000 only list polls, then fails and recovers on next tick.
    detailInterval.set(false);
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(500);
    controller.expectNone(detail);
    const failedPoll = controller.expectOne(list);
    const pollErr = new Error('transient poll failure');
    failedPoll.error(pollErr);
    await vi.advanceTimersByTimeAsync(0);
    expect(items.status()).toBe('error');
    expect(items.error()).toBe(pollErr);

    await vi.advanceTimersByTimeAsync(1000);
    controller.expectOne(list).flush([{ id: '1', name: 'recovered' }]);
    await vi.advanceTimersByTimeAsync(0);
    expect(items.status()).toBe('success');
    expect(items.data()).toEqual([{ id: '1', name: 'recovered' }]);

    // Next poll starts and is aborted by gyro.reset(), stopping further polls.
    await vi.advanceTimersByTimeAsync(1000);
    const inFlightPoll = controller.expectOne(list);
    gyro.reset();
    expect(inFlightPoll.aborted).toBe(true);
    expect(items.status()).toBe('idle');

    await vi.advanceTimersByTimeAsync(5000);
    controller.expectNone(list);
    controller.verify();
  });

  it('drives polled queries with declarative stub() and pauses/resumes across visibility transitions under fake timers', async () => {
    let version = 0;
    const list = defineQuery({
      handler: (): Promise<Item[]> => Promise.reject(new Error('real handler must not run')),
      pollIntervalMs: 1000,
    });

    TestBed.configureTestingModule({
      providers: [
        provideGyroTesting(
          stub(list, () => {
            version += 1;
            return [{ id: '1', name: `v${version}` }];
          }),
        ),
      ],
    });
    const controller = TestBed.inject(GyroTestingController);
    const doc = TestBed.inject(DOCUMENT);
    let visibility: DocumentVisibilityState = 'visible';
    vi.spyOn(doc, 'visibilityState', 'get').mockImplementation(() => visibility);
    const setVisibility = (next: DocumentVisibilityState) => {
      visibility = next;
      doc.dispatchEvent(new Event('visibilitychange'));
    };

    @Component({ selector: 'lib-seam-poll-stub-host', template: '' })
    class Host {
      readonly items = injectQuery(list);
    }

    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const { items } = fixture.componentInstance;

    await vi.advanceTimersByTimeAsync(0);
    expect(items.data()).toEqual([{ id: '1', name: 'v1' }]);

    await vi.advanceTimersByTimeAsync(1000);
    expect(items.data()).toEqual([{ id: '1', name: 'v2' }]);

    // Hidden tab pauses polling; returning visible overdue catches up immediately.
    setVisibility('hidden');
    await vi.advanceTimersByTimeAsync(5000);
    expect(items.data()).toEqual([{ id: '1', name: 'v2' }]);

    setVisibility('visible');
    await vi.advanceTimersByTimeAsync(0);
    expect(items.data()).toEqual([{ id: '1', name: 'v3' }]);
    controller.verify();
  });
});

describe('change channels and cache updates with provideGyroTesting and GyroTestingController', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('intercepts channels strictly, proves expectTypeOf inference, live connected transitions, and error cases', async () => {
    @Injectable({ providedIn: 'root' })
    class StreamTagPrefix {
      readonly prefix = 'live';
    }

    const realSseConnect = vi.fn((_controls: ChannelControls<{ id: string }>) => vi.fn());
    const realWsConnect = vi.fn((_controls: ChannelControls<Item>) => vi.fn());
    const setupSpy = vi.fn();

    const list = defineQuery({
      handler: (): Promise<Item[]> => Promise.reject(new Error('real handler must not run')),
      tags: [itemTags.all()],
    });
    const byId = defineQuery({
      handler: (_id: string): Promise<Item> =>
        Promise.reject(new Error('real handler must not run')),
      tags: (id) => [itemTags.byId(id)],
    });

    const sseChannel = defineChannel(() => {
      const prefix = inject(StreamTagPrefix).prefix;
      setupSpy(prefix);
      return {
        connect: realSseConnect,
        onEvent: (event: { id: string }, ctx) => {
          ctx.invalidate(itemTags.all(), itemTags.byId(event.id));
        },
        coalesceMs: 50,
        reconnectTags: [itemTags.all()],
      };
    });

    const wsChannel = defineChannel({
      connect: realWsConnect,
      onEvent: (item: Item, ctx) => {
        ctx.setQueryData(byId, item.id, item);
        ctx.update(list, (items) => items.map((entry) => (entry.id === item.id ? item : entry)));
      },
      coalesceMs: 50,
    });

    const unregistered = defineChannel({
      connect: (_controls: ChannelControls<string>) => undefined,
      onEvent: () => undefined,
    });

    expectTypeOf(sseChannel).toEqualTypeOf<ChannelDefinition<{ id: string }>>();
    expectTypeOf(wsChannel).toEqualTypeOf<ChannelDefinition<Item>>();

    TestBed.configureTestingModule({
      providers: [provideGyro({ channels: [sseChannel, wsChannel] }), provideGyroTesting()],
    });
    const controller = TestBed.inject(GyroTestingController);
    const sse = controller.channel(sseChannel);
    const ws = controller.channel(wsChannel);

    expectTypeOf(sse).toEqualTypeOf<TestChannel<{ id: string }>>();
    expectTypeOf(ws).toEqualTypeOf<TestChannel<Item>>();
    void (() => {
      // @ts-expect-error wrong event type for sse channel
      sse.emit({ id: 42 });
      // @ts-expect-error wrong event type for ws channel
      ws.emit('bad');
    });

    // Unregistered channel throws immediately; disconnected emit/reconnect throw before subscribe.
    expect(() => controller.channel(unregistered)).toThrow(/not registered/i);
    expect(sse.connected).toBe(false);
    expect(ws.connected).toBe(false);
    expect(() => sse.emit({ id: '1' })).toThrow(/disconnected/i);
    expect(() => ws.reconnect()).toThrow(/disconnected/i);
    expect(setupSpy).not.toHaveBeenCalled();

    const selectedId = signal<string | typeof SKIP>(SKIP);
    @Component({ selector: 'lib-seam-ch-host', template: '' })
    class Host {
      readonly items = injectQuery(list);
      readonly detail = injectQuery(byId, selectedId);
      readonly gyro = injectGyro();
    }

    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const { items, detail, gyro } = fixture.componentInstance;

    expect(sse.connected).toBe(true);
    expect(ws.connected).toBe(true);
    expect(setupSpy).toHaveBeenCalledTimes(1);
    expect(setupSpy).toHaveBeenCalledWith('live');
    expect(realSseConnect).not.toHaveBeenCalled();
    expect(realWsConnect).not.toHaveBeenCalled();

    controller.expectOne(list).flush([{ id: '1', name: 'v1' }]);
    await vi.advanceTimersByTimeAsync(0);

    selectedId.set('1');
    fixture.detectChanges();
    controller.expectOne(byId, '1').flush({ id: '1', name: 'v1' });
    await vi.advanceTimersByTimeAsync(0);

    // 10x SSE burst collapses into 1 refetch at 50ms.
    for (let i = 0; i < 10; i++) {
      sse.emit({ id: '1' });
    }
    await vi.advanceTimersByTimeAsync(49);
    controller.expectNone(list);
    await vi.advanceTimersByTimeAsync(1);
    const listCall = controller.expectOne(list);
    const detailCall = controller.expectOne(byId, '1');

    // WS direct push applies immediately (0ms) and leaves the running fetches alone.
    ws.emit({ id: '1', name: 'ws-live' });
    expect(listCall.aborted).toBe(false);
    expect(detailCall.aborted).toBe(false);
    expect(items.data()).toEqual([{ id: '1', name: 'ws-live' }]);
    expect(detail.data()).toEqual({ id: '1', name: 'ws-live' });
    controller.expectNone(list);
    controller.expectNone(byId);

    // The push is applied again as those fetches land, keeping their other changes.
    listCall.flush([
      { id: '1', name: 'v2' },
      { id: '2', name: 'added' },
    ]);
    detailCall.flush({ id: '1', name: 'v2' });
    await vi.advanceTimersByTimeAsync(0);
    expect(items.data()).toEqual([
      { id: '1', name: 'ws-live' },
      { id: '2', name: 'added' },
    ]);
    expect(detail.data()).toEqual({ id: '1', name: 'ws-live' });

    // reset() disconnects channels; remounting reconnects without re-running Setup Factory.
    gyro.reset();
    expect(sse.connected).toBe(false);
    expect(ws.connected).toBe(false);
    expect(() => sse.emit({ id: '1' })).toThrow(/disconnected/i);

    fixture.destroy();
    const remount = TestBed.createComponent(Host);
    remount.detectChanges();
    expect(sse.connected).toBe(true);
    expect(ws.connected).toBe(true);
    expect(setupSpy).toHaveBeenCalledTimes(1);
    controller.expectOne(list).flush([{ id: '1', name: 'after-reset' }]);
    controller.expectOne(byId, '1').flush({ id: '1', name: 'after-reset' });
    await vi.advanceTimersByTimeAsync(0);

    // Root destroy disconnects; SSR keeps channels disconnected.
    TestBed.resetTestingModule();
    expect(sse.connected).toBe(false);
    expect(realSseConnect).not.toHaveBeenCalled();
    expect(realWsConnect).not.toHaveBeenCalled();

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'server' },
        provideGyro({ channels: [sseChannel] }),
        provideGyroTesting(),
      ],
    });
    const ssrController = TestBed.inject(GyroTestingController);
    const ssrFixture = TestBed.createComponent(Host);
    ssrFixture.detectChanges();
    expect(ssrController.channel(sseChannel).connected).toBe(false);
    expect(() => ssrController.channel(sseChannel).emit({ id: '1' })).toThrow(/disconnected/i);
  });
});
