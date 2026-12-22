import { Component, inject, Injectable, PLATFORM_ID, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  defineChannel,
  defineQuery,
  defineTag,
  injectGyro,
  injectQuery,
  provideGyro,
  SKIP,
  type ChannelControls,
} from 'ng-gyro';
import {
  GyroTestingController,
  provideGyroTesting,
  stub,
  type TestChannel,
} from '../public-api';

interface Task {
  readonly id: string;
  readonly title: string;
}

type TaskEvent =
  | { readonly type: 'invalidated'; readonly id: string }
  | { readonly type: 'updated'; readonly task: Task };

const tasksTag = defineTag('test-channel-tasks');
const taskByIdTag = defineTag((id: string) => `test-channel-task:${id}`);
const summaryTag = defineTag('test-channel-summary');

describe('Change Channel interception & GyroTestingController.channel()', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('automatically intercepts every registered channel connect while preserving Setup Factory DI and real onEvent execution', async () => {
    @Injectable({ providedIn: 'root' })
    class StreamPrefix {
      readonly value = 'ws-prefix';
    }

    const setupSpy = vi.fn();
    const realConnectA = vi.fn((_controls: ChannelControls<TaskEvent>) => vi.fn());
    const realConnectB = vi.fn((_controls: ChannelControls<string>) => vi.fn());
    const receivedFromA: { prefix: string; event: TaskEvent }[] = [];
    const receivedFromB: string[] = [];

    const channelA = defineChannel(() => {
      const prefix = inject(StreamPrefix).value;
      setupSpy(prefix);
      return {
        connect: realConnectA,
        onEvent: (event, ctx) => {
          receivedFromA.push({ prefix, event });
          if (event.type === 'invalidated') {
            ctx.invalidate(tasksTag(), taskByIdTag(event.id));
          }
        },
        coalesceMs: 0,
      };
    });

    const channelB = defineChannel({
      connect: realConnectB,
      onEvent: (event, ctx) => {
        receivedFromB.push(event);
        ctx.invalidate(summaryTag());
      },
      coalesceMs: 0,
    });

    const listQuery = defineQuery({
      handler: (): Promise<Task[]> => Promise.reject(new Error('real query handler must not run')),
      tags: [tasksTag()],
    });
    const summaryQuery = defineQuery({
      handler: (): Promise<number> => Promise.reject(new Error('real query handler must not run')),
      tags: [summaryTag()],
    });

    TestBed.configureTestingModule({
      providers: [provideGyro({ channels: [channelA, channelB] }), provideGyroTesting()],
    });
    const controller = TestBed.inject(GyroTestingController);

    // Setup Factory remains lazy before first subscriber, and real connect never runs.
    expect(setupSpy).not.toHaveBeenCalled();
    expect(realConnectA).not.toHaveBeenCalled();
    expect(realConnectB).not.toHaveBeenCalled();

    const chA = controller.channel(channelA);
    const chB = controller.channel(channelB);
    expectTypeOf(chA).toEqualTypeOf<TestChannel<TaskEvent>>();
    expectTypeOf(chB).toEqualTypeOf<TestChannel<string>>();

    // Type-level negative check: mismatched event payloads must fail tsc.
    void (() => {
      // @ts-expect-error wrong event shape for TaskEvent
      chA.emit({ type: 'invalidated', id: 123 });
      // @ts-expect-error wrong event type for string channel
      chB.emit(42);
    });

    @Component({ selector: 'lib-ch-intercept-host', template: '' })
    class Host {
      readonly tasks = injectQuery(listQuery);
      readonly summary = injectQuery(summaryQuery);
    }

    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();

    controller.expectOne(listQuery).flush([{ id: '1', title: 'v1' }]);
    controller.expectOne(summaryQuery).flush(1);
    await vi.advanceTimersByTimeAsync(0);

    expect(setupSpy).toHaveBeenCalledTimes(1);
    expect(setupSpy).toHaveBeenCalledWith('ws-prefix');
    expect(realConnectA).not.toHaveBeenCalled();
    expect(realConnectB).not.toHaveBeenCalled();

    chA.emit({ type: 'invalidated', id: '1' });
    chB.emit('tick');

    expect(receivedFromA).toEqual([
      { prefix: 'ws-prefix', event: { type: 'invalidated', id: '1' } },
    ]);
    expect(receivedFromB).toEqual(['tick']);

    controller.expectOne(listQuery).flush([{ id: '1', title: 'v2' }]);
    controller.expectOne(summaryQuery).flush(2);
    await vi.advanceTimersByTimeAsync(0);

    expect(fixture.componentInstance.tasks.data()).toEqual([{ id: '1', title: 'v2' }]);
    expect(fixture.componentInstance.summary.data()).toBe(2);
    expect(realConnectA).not.toHaveBeenCalled();
    expect(realConnectB).not.toHaveBeenCalled();
    controller.verify();
  });

  it('intercepts channels regardless of whether provideGyroTesting precedes or follows provideGyro', () => {
    const realConnect = vi.fn((_controls: ChannelControls<string>) => vi.fn());
    const channel = defineChannel({
      connect: realConnect,
      onEvent: () => undefined,
    });
    const listQuery = defineQuery({
      handler: (): Promise<Task[]> => Promise.reject(new Error('real query handler must not run')),
    });

    TestBed.configureTestingModule({
      providers: [provideGyroTesting(), provideGyro({ channels: [channel] })],
    });
    const controller = TestBed.inject(GyroTestingController);
    const testChannel = controller.channel(channel);
    expect(testChannel.connected).toBe(false);

    @Component({ selector: 'lib-ch-order-host', template: '' })
    class Host {
      readonly tasks = injectQuery(listQuery);
    }

    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();

    expect(testChannel.connected).toBe(true);
    expect(realConnect).not.toHaveBeenCalled();
    controller.expectOne(listQuery);
    controller.verify();
  });

  it('reflects live subscriber-gated connected state across mount, unmount, reset, remount, and root destroy', async () => {
    const setupSpy = vi.fn();
    const realConnect = vi.fn((_controls: ChannelControls<string>) => vi.fn());
    const events: string[] = [];

    const channel = defineChannel(() => {
      setupSpy();
      return {
        connect: realConnect,
        onEvent: (event, ctx) => {
          events.push(event);
          ctx.invalidate(tasksTag());
        },
        coalesceMs: 0,
      };
    });

    const listQuery = defineQuery({
      handler: (): Promise<Task[]> => Promise.reject(new Error('real query handler must not run')),
      tags: [tasksTag()],
    });
    const detailQuery = defineQuery({
      handler: (_id: string): Promise<Task> =>
        Promise.reject(new Error('real query handler must not run')),
    });

    TestBed.configureTestingModule({
      providers: [provideGyro({ channels: [channel] }), provideGyroTesting()],
    });
    const controller = TestBed.inject(GyroTestingController);
    const testChannel = controller.channel(channel);

    // Before first active subscriber: disconnected.
    expect(testChannel.connected).toBe(false);

    // Mounting a SKIPped query must NOT connect the channel.
    const selectedId = signal<string | typeof SKIP>(SKIP);

    @Component({ selector: 'lib-ch-skip-host', template: '' })
    class SkipHost {
      readonly detail = injectQuery(detailQuery, selectedId);
    }

    const skipFixture = TestBed.createComponent(SkipHost);
    skipFixture.detectChanges();
    expect(testChannel.connected).toBe(false);
    skipFixture.destroy();

    @Component({ selector: 'lib-ch-lifecycle-host', template: '' })
    class Host {
      readonly tasks = injectQuery(listQuery);
      readonly gyro = injectGyro();
    }

    // First active subscriber connects the channel.
    const fixture1 = TestBed.createComponent(Host);
    fixture1.detectChanges();
    expect(testChannel.connected).toBe(true);
    expect(controller.channel(channel).connected).toBe(true);
    expect(setupSpy).toHaveBeenCalledTimes(1);

    controller.expectOne(listQuery).flush([{ id: '1', title: 'v1' }]);
    await vi.advanceTimersByTimeAsync(0);

    // Unmounting all subscribers (route swap) keeps the channel connected.
    fixture1.destroy();
    expect(testChannel.connected).toBe(true);

    // injectGyro().reset() disconnects the channel.
    TestBed.runInInjectionContext(() => injectGyro().reset());
    expect(testChannel.connected).toBe(false);
    expect(controller.channel(channel).connected).toBe(false);

    // Remounting a query subscriber reconnects automatically without re-running Setup Factory.
    const fixture2 = TestBed.createComponent(Host);
    fixture2.detectChanges();
    expect(testChannel.connected).toBe(true);
    expect(setupSpy).toHaveBeenCalledTimes(1);

    controller.expectOne(listQuery).flush([{ id: '1', title: 'v2' }]);
    await vi.advanceTimersByTimeAsync(0);

    // Emitting on the originally obtained TestChannel handle works on the reconnected session.
    testChannel.emit('after-remount');
    expect(events).toEqual(['after-remount']);
    controller.expectOne(listQuery).flush([{ id: '1', title: 'v3' }]);
    await vi.advanceTimersByTimeAsync(0);
    expect(fixture2.componentInstance.tasks.data()).toEqual([{ id: '1', title: 'v3' }]);

    // Root destroy disconnects the channel.
    TestBed.resetTestingModule();
    expect(testChannel.connected).toBe(false);
    expect(() => testChannel.emit('after-destroy')).toThrow(/disconnected/i);
    expect(() => testChannel.reconnect()).toThrow(/disconnected/i);
    expect(realConnect).not.toHaveBeenCalled();
  });

  it('throws a clear error immediately when requesting an unregistered channel', () => {
    const registered = defineChannel({
      connect: (_controls: ChannelControls<string>) => undefined,
      onEvent: () => undefined,
    });
    const unregistered = defineChannel({
      connect: (_controls: ChannelControls<string>) => undefined,
      onEvent: () => undefined,
    });

    // Other channels registered, requested channel missing
    TestBed.configureTestingModule({
      providers: [provideGyro({ channels: [registered] }), provideGyroTesting()],
    });
    const controller1 = TestBed.inject(GyroTestingController);
    expect(() => controller1.channel(unregistered)).toThrow(/not registered/i);

    // Empty channels list
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [provideGyro({ channels: [] }), provideGyroTesting()],
    });
    const controller2 = TestBed.inject(GyroTestingController);
    expect(() => controller2.channel(unregistered)).toThrow(/not registered/i);

    // provideGyro omitted altogether
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideGyroTesting()] });
    const controller3 = TestBed.inject(GyroTestingController);
    expect(() => controller3.channel(unregistered)).toThrow(/not registered/i);
  });

  it('throws a clear error when calling emit() or reconnect() while disconnected (before subscribe, after reset, or on SSR)', async () => {
    const onEventSpy = vi.fn();
    const channel = defineChannel({
      connect: (_controls: ChannelControls<string>) => undefined,
      onEvent: (event, ctx) => {
        onEventSpy(event);
        ctx.invalidate(tasksTag());
      },
      coalesceMs: 0,
    });
    const listQuery = defineQuery({
      handler: (): Promise<Task[]> => Promise.reject(new Error('real query handler must not run')),
      tags: [tasksTag()],
    });

    TestBed.configureTestingModule({
      providers: [provideGyro({ channels: [channel] }), provideGyroTesting()],
    });
    const controller = TestBed.inject(GyroTestingController);
    const testChannel = controller.channel(channel);

    // Before first subscriber
    expect(testChannel.connected).toBe(false);
    expect(() => testChannel.emit('early')).toThrow(/disconnected/i);
    expect(() => testChannel.reconnect()).toThrow(/disconnected/i);
    expect(onEventSpy).not.toHaveBeenCalled();

    @Component({ selector: 'lib-ch-disconn-host', template: '' })
    class Host {
      readonly tasks = injectQuery(listQuery);
      readonly gyro = injectGyro();
    }

    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    controller.expectOne(listQuery).flush([{ id: '1', title: 'v1' }]);
    await vi.advanceTimersByTimeAsync(0);

    // After injectGyro().reset()
    fixture.componentInstance.gyro.reset();
    expect(testChannel.connected).toBe(false);
    expect(() => testChannel.emit('after-reset')).toThrow(/disconnected/i);
    expect(() => testChannel.reconnect()).toThrow(/disconnected/i);
    expect(onEventSpy).not.toHaveBeenCalled();
    controller.expectNone(listQuery);
    controller.verify();

    // On SSR: registered, never connects, emit/reconnect throw disconnected
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'server' },
        provideGyro({ channels: [channel] }),
        provideGyroTesting(),
      ],
    });
    const ssrController = TestBed.inject(GyroTestingController);
    const ssrFixture = TestBed.createComponent(Host);
    ssrFixture.detectChanges();
    const ssrChannel = ssrController.channel(channel);
    expect(ssrChannel.connected).toBe(false);
    expect(() => ssrChannel.emit('ssr')).toThrow(/disconnected/i);
    expect(() => ssrChannel.reconnect()).toThrow(/disconnected/i);
    expect(onEventSpy).not.toHaveBeenCalled();
  });

  it('drives real coalescing, Trailing Refetch, reconnect catch-up, and setQueryData deterministically under fake timers', async () => {
    const listQuery = defineQuery({
      handler: (): Promise<Task[]> => Promise.reject(new Error('real query handler must not run')),
      tags: [tasksTag()],
    });
    const detailQuery = defineQuery({
      handler: (_id: string): Promise<Task> =>
        Promise.reject(new Error('real query handler must not run')),
      tags: (id) => [taskByIdTag(id)],
    });
    const summaryQuery = defineQuery({
      handler: (): Promise<number> => Promise.reject(new Error('real query handler must not run')),
      tags: [summaryTag()],
    });

    const sseChannel = defineChannel({
      connect: (_controls: ChannelControls<{ id: string }>) => {
        throw new Error('real SSE connect must not run');
      },
      onEvent: (event, ctx) => {
        ctx.invalidate(tasksTag(), taskByIdTag(event.id));
      },
      coalesceMs: 50,
      reconnectTags: [tasksTag()],
    });

    const wsChannel = defineChannel({
      connect: (_controls: ChannelControls<Task>) => {
        throw new Error('real WS connect must not run');
      },
      onEvent: (task, ctx) => {
        ctx.setQueryData(detailQuery, task.id, task);
        ctx.setQueryData(listQuery, (prev) =>
          prev ? prev.map((item) => (item.id === task.id ? task : item)) : [task],
        );
      },
      coalesceMs: 50,
    });

    TestBed.configureTestingModule({
      providers: [provideGyro({ channels: [sseChannel, wsChannel] }), provideGyroTesting()],
    });
    const controller = TestBed.inject(GyroTestingController);

    @Component({ selector: 'lib-ch-drive-host', template: '' })
    class Host {
      readonly tasks = injectQuery(listQuery);
      readonly detail = injectQuery(detailQuery, () => '1');
      readonly summary = injectQuery(summaryQuery);
    }

    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const host = fixture.componentInstance;

    controller.expectOne(listQuery).flush([{ id: '1', title: 'v1' }]);
    controller.expectOne(detailQuery, '1').flush({ id: '1', title: 'v1' });
    controller.expectOne(summaryQuery).flush(1);
    await vi.advanceTimersByTimeAsync(0);

    const sse = controller.channel(sseChannel);
    const ws = controller.channel(wsChannel);

    // 1. Coalescing: 10 rapid events collapse into 1 refetch at 50ms.
    for (let i = 0; i < 10; i++) {
      sse.emit({ id: '1' });
    }
    await vi.advanceTimersByTimeAsync(49);
    controller.expectNone(listQuery);
    controller.expectNone(detailQuery);

    await vi.advanceTimersByTimeAsync(1);
    const listRefetch = controller.expectOne(listQuery);
    const detailRefetch = controller.expectOne(detailQuery, '1');
    controller.expectNone(summaryQuery);

    // 2. Trailing Refetch: another SSE event flushes while listRefetch is in flight -> no duplicate call yet.
    sse.emit({ id: '1' });
    await vi.advanceTimersByTimeAsync(50);
    controller.expectNone(listQuery);

    listRefetch.flush([{ id: '1', title: 'v2' }]);
    detailRefetch.flush({ id: '1', title: 'v2' });
    await vi.advanceTimersByTimeAsync(0);
    expect(host.tasks.data()).toEqual([{ id: '1', title: 'v2' }]);
    expect(host.tasks.isFetching()).toBe(true);

    controller.expectOne(listQuery).flush([{ id: '1', title: 'v3' }]);
    controller.expectOne(detailQuery, '1').flush({ id: '1', title: 'v3' });
    await vi.advanceTimersByTimeAsync(0);
    expect(host.tasks.data()).toEqual([{ id: '1', title: 'v3' }]);
    expect(host.detail.data()).toEqual({ id: '1', title: 'v3' });

    // 3. Reconnect catch-up with reconnectTags: invalidates only tasksTag after coalesceMs.
    sse.reconnect();
    await vi.advanceTimersByTimeAsync(49);
    controller.expectNone(listQuery);
    await vi.advanceTimersByTimeAsync(1);
    const reconnectListCall = controller.expectOne(listQuery);
    controller.expectNone(detailQuery);
    controller.expectNone(summaryQuery);

    // 4. Direct cache write (setQueryData) via WS channel: applies synchronously (0ms),
    // supersedes in-flight list refetch (aborting it), and issues zero GETs.
    ws.emit({ id: '1', title: 'ws-pushed' });
    expect(vi.getTimerCount()).toBe(0);
    expect(reconnectListCall.aborted).toBe(true);
    expect(host.detail.data()).toEqual({ id: '1', title: 'ws-pushed' });
    expect(host.tasks.data()).toEqual([{ id: '1', title: 'ws-pushed' }]);
    controller.expectNone(listQuery);
    controller.expectNone(detailQuery);

    // Late flush on superseded list call is ignored.
    reconnectListCall.flush([{ id: '1', title: 'stale-reconnect' }]);
    await vi.advanceTimersByTimeAsync(0);
    expect(host.tasks.data()).toEqual([{ id: '1', title: 'ws-pushed' }]);

    // 5. Reconnect catch-up without reconnectTags (wsChannel): refetches all active entries,
    // and marks unsubscribed warm entries stale with zero background fetches.
    @Component({ selector: 'lib-ch-idle-host', template: '' })
    class IdleHost {
      readonly detail2 = injectQuery(detailQuery, () => '2');
    }

    const idleFixture = TestBed.createComponent(IdleHost);
    idleFixture.detectChanges();
    controller.expectOne(detailQuery, '2').flush({ id: '2', title: 'warm-v1' });
    await vi.advanceTimersByTimeAsync(0);
    idleFixture.destroy();

    ws.reconnect();
    await vi.advanceTimersByTimeAsync(50);

    controller.expectOne(listQuery).flush([{ id: '1', title: 'after-all-reconnect' }]);
    controller.expectOne(detailQuery, '1').flush({ id: '1', title: 'after-all-reconnect' });
    controller.expectOne(summaryQuery).flush(99);
    controller.expectNone(detailQuery, '2');
    await vi.advanceTimersByTimeAsync(0);

    expect(host.summary.data()).toBe(99);

    // Remounting the unsubscribed warm entry refetches because reconnect marked it stale.
    const idleRemount = TestBed.createComponent(IdleHost);
    idleRemount.detectChanges();
    expect(idleRemount.componentInstance.detail2.data()).toEqual({ id: '2', title: 'warm-v1' });
    controller.expectOne(detailQuery, '2').flush({ id: '2', title: 'warm-v2' });
    await vi.advanceTimersByTimeAsync(0);
    expect(idleRemount.componentInstance.detail2.data()).toEqual({ id: '2', title: 'warm-v2' });

    controller.verify();
  });

  it('works alongside declarative stub() handlers in provideGyroTesting()', async () => {
    let version = 1;
    const listQuery = defineQuery({
      handler: (): Promise<Task[]> => Promise.reject(new Error('real query handler must not run')),
      tags: [tasksTag()],
    });
    const channel = defineChannel({
      connect: (_controls: ChannelControls<void>) => {
        throw new Error('real connect must not run');
      },
      onEvent: (_event, ctx) => ctx.invalidate(tasksTag()),
      coalesceMs: 50,
    });

    TestBed.configureTestingModule({
      providers: [
        provideGyro({ channels: [channel] }),
        provideGyroTesting(stub(listQuery, () => [{ id: '1', title: `v${version}` }])),
      ],
    });
    const controller = TestBed.inject(GyroTestingController);

    @Component({ selector: 'lib-ch-stub-host', template: '' })
    class Host {
      readonly tasks = injectQuery(listQuery);
    }

    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    expect(fixture.componentInstance.tasks.data()).toEqual([{ id: '1', title: 'v1' }]);

    version = 2;
    controller.channel(channel).emit(undefined);
    await vi.advanceTimersByTimeAsync(50);
    await vi.advanceTimersByTimeAsync(0);
    expect(fixture.componentInstance.tasks.data()).toEqual([{ id: '1', title: 'v2' }]);
    controller.verify();
  });

  describe('per-TestBed isolation', () => {
    const sharedChannel = defineChannel({
      connect: (_controls: ChannelControls<string>) => {
        throw new Error('real connect must not run');
      },
      onEvent: () => undefined,
    });
    const sharedQuery = defineQuery({
      handler: (): Promise<string> => Promise.reject(new Error('real query handler must not run')),
    });
    const sharedProviders = [provideGyro({ channels: [sharedChannel] }), provideGyroTesting()];

    @Component({ selector: 'lib-ch-iso-host', template: '' })
    class IsoHost {
      readonly q = injectQuery(sharedQuery);
    }

    it('connects the shared channel in the first TestBed', () => {
      TestBed.configureTestingModule({ providers: sharedProviders });
      const controller = TestBed.inject(GyroTestingController);
      const fixture = TestBed.createComponent(IsoHost);
      fixture.detectChanges();
      expect(controller.channel(sharedChannel).connected).toBe(true);
      controller.expectOne(sharedQuery);
      controller.verify();
    });

    it('starts the next TestBed with the shared channel disconnected until subscribed', () => {
      TestBed.configureTestingModule({ providers: sharedProviders });
      const controller = TestBed.inject(GyroTestingController);
      expect(controller.channel(sharedChannel).connected).toBe(false);
      expect(() => controller.channel(sharedChannel).emit('early')).toThrow(/disconnected/i);
      controller.verify();
    });
  });
});
