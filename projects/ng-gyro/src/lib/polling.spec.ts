import {
  Component,
  createComponent,
  DOCUMENT,
  PLATFORM_ID,
  provideZonelessChangeDetection,
  signal,
  type Signal,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { createApplication } from '@angular/platform-browser';
import { type } from 'arktype';
import { type QueryOptions } from '../public-api';
import { provideGyro } from './config';
import { injectGyro } from './inject-gyro';
import { injectMutation } from './inject-mutation';
import { injectQuery, SKIP } from './inject-query';
import { defineMutation } from './mutation';
import { defineQuery, type QueryDefinition } from './query';
import { SchemaValidationError } from './schema-validation';
import { deferred, mountQuery } from './spec-helpers';
import { defineTag, type Tag } from './tag';

interface Task {
  id: string;
  title: string;
}

const TaskSchema = type({ id: 'string', title: 'string' });

function polledQueuedQuery<TData>(options: {
  pollIntervalMs?: number;
  tags?: readonly Tag[];
  setupFactory?: boolean;
}) {
  const calls: ReturnType<typeof deferred<TData>>[] = [];
  const handler = vi.fn(() => {
    const call = deferred<TData>();
    calls.push(call);
    return call.promise;
  });
  const config = {
    handler,
    tags: options.tags,
    pollIntervalMs: options.pollIntervalMs,
  };
  const query = options.setupFactory ? defineQuery(() => config) : defineQuery(config);
  return { query, handler, calls };
}

/** Flushes pending microtasks and 0ms framework timers without advancing fake time. */
function flushMicrotasks() {
  return vi.advanceTimersByTimeAsync(0);
}

describe('defineQuery polling and core fixed-delay lifecycle', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('refetches on a fixed-delay interval after each fetch settles when pollIntervalMs is configured directly on defineQuery', async () => {
    const { query, handler, calls } = polledQueuedQuery<Task[]>({ pollIntervalMs: 1000 });
    const { ref } = mountQuery(query);

    expect(handler).toHaveBeenCalledTimes(1);

    calls[0].resolve([{ id: '1', title: 'v1' }]);
    await flushMicrotasks();
    expect(ref.data()).toEqual([{ id: '1', title: 'v1' }]);

    await vi.advanceTimersByTimeAsync(999);
    expect(handler).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);
    expect(handler).toHaveBeenCalledTimes(2);

    calls[1].resolve([{ id: '1', title: 'v2' }]);
    await flushMicrotasks();
    expect(ref.data()).toEqual([{ id: '1', title: 'v2' }]);

    await vi.advanceTimersByTimeAsync(1000);
    expect(handler).toHaveBeenCalledTimes(3);

    calls[2].resolve([{ id: '1', title: 'v3' }]);
    await flushMicrotasks();
    expect(ref.data()).toEqual([{ id: '1', title: 'v3' }]);
  });

  it('refetches on a fixed-delay interval when pollIntervalMs is returned from a Setup Factory', async () => {
    const { query, handler, calls } = polledQueuedQuery<Task[]>({
      pollIntervalMs: 500,
      setupFactory: true,
    });
    const { ref } = mountQuery(query);

    expect(handler).toHaveBeenCalledTimes(1);
    calls[0].resolve([{ id: '1', title: 'initial' }]);
    await flushMicrotasks();

    await vi.advanceTimersByTimeAsync(499);
    expect(handler).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);
    expect(handler).toHaveBeenCalledTimes(2);

    calls[1].resolve([{ id: '1', title: 'polled' }]);
    await flushMicrotasks();
    expect(ref.data()).toEqual([{ id: '1', title: 'polled' }]);
  });

  it.each([0, -1, -100, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])(
    'treats non-positive or non-finite pollIntervalMs (%s) on defineQuery as disabled',
    async (invalidInterval) => {
      const { query, handler, calls } = polledQueuedQuery<Task[]>({
        pollIntervalMs: invalidInterval,
      });
      const { ref } = mountQuery(query);

      expect(handler).toHaveBeenCalledTimes(1);
      calls[0].resolve([{ id: '1', title: 'v1' }]);
      await flushMicrotasks();
      expect(ref.status()).toBe('success');

      expect(vi.getTimerCount()).toBe(0);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(handler).toHaveBeenCalledTimes(1);
    },
  );

  it('measures fixed-delay cadence from fetch settlement so slow responses never bunch up ticks', async () => {
    const { query, handler, calls } = polledQueuedQuery<Task[]>({ pollIntervalMs: 1000 });
    mountQuery(query);

    expect(handler).toHaveBeenCalledTimes(1);

    // First fetch takes 2500ms (> 2 intervals): no overlapping ticks fire while in flight.
    await vi.advanceTimersByTimeAsync(2500);
    expect(handler).toHaveBeenCalledTimes(1);

    calls[0].resolve([{ id: '1', title: 'slow-1' }]);
    await flushMicrotasks();

    // Full 1000ms delay measured from settlement at t=2500.
    await vi.advanceTimersByTimeAsync(999);
    expect(handler).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);
    expect(handler).toHaveBeenCalledTimes(2);

    // Second fetch takes 1500ms.
    await vi.advanceTimersByTimeAsync(1500);
    expect(handler).toHaveBeenCalledTimes(2);

    calls[1].resolve([{ id: '1', title: 'slow-2' }]);
    await flushMicrotasks();

    await vi.advanceTimersByTimeAsync(999);
    expect(handler).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(1);
    expect(handler).toHaveBeenCalledTimes(3);
  });

  it('resets the poll countdown to a full interval after a manual invalidate() fetch settles', async () => {
    const { query, handler, calls } = polledQueuedQuery<Task[]>({ pollIntervalMs: 1000 });
    const { ref } = mountQuery(query);

    calls[0].resolve([{ id: '1', title: 'v1' }]);
    await flushMicrotasks();

    // At t=600, manual invalidate starts a refetch that settles at t=800.
    await vi.advanceTimersByTimeAsync(600);
    ref.invalidate();
    expect(handler).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(200);
    calls[1].resolve([{ id: '1', title: 'v2' }]);
    await flushMicrotasks();

    // Original t=1000 tick must not fire; countdown is a full 1000ms from t=800.
    await vi.advanceTimersByTimeAsync(999);
    expect(handler).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(1);
    expect(handler).toHaveBeenCalledTimes(3);
  });

  it('resets the poll countdown to a full interval after a mutation tag invalidation fetch settles', async () => {
    const tasksTag = defineTag('tasks')();
    const { query, handler, calls } = polledQueuedQuery<Task[]>({
      pollIntervalMs: 1000,
      tags: [tasksTag],
    });
    const saveTask = defineMutation({
      handler: async () => ({ ok: true }),
      invalidates: [tasksTag],
    });

    @Component({ selector: 'lib-mutation-poll-host', template: '' })
    class Host {
      readonly tasks = injectQuery(query);
      readonly save = injectMutation(saveTask);
    }

    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();

    calls[0].resolve([{ id: '1', title: 'v1' }]);
    await flushMicrotasks();

    await vi.advanceTimersByTimeAsync(700);
    await fixture.componentInstance.save.mutateAsync();
    expect(handler).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(100);
    calls[1].resolve([{ id: '1', title: 'v2' }]);
    await flushMicrotasks();

    // Countdown reset to full 1000ms from mutation refetch settlement at t=800.
    await vi.advanceTimersByTimeAsync(999);
    expect(handler).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(1);
    expect(handler).toHaveBeenCalledTimes(3);
  });

  it('coalesces a poll tick while a fetch is already in flight without queueing a trailing refetch', async () => {
    const { query, handler, calls } = polledQueuedQuery<Task[]>({ pollIntervalMs: 1000 });
    const { ref } = mountQuery(query);

    calls[0].resolve([{ id: '1', title: 'v1' }]);
    await flushMicrotasks();

    // Start an invalidation fetch at t=600 that spans past the original t=1000 poll deadline.
    await vi.advanceTimersByTimeAsync(600);
    ref.invalidate();
    expect(handler).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(500);
    expect(handler).toHaveBeenCalledTimes(2);

    // Resolving at t=1100 must NOT trigger a trailing refetch immediately.
    calls[1].resolve([{ id: '1', title: 'v2' }]);
    await flushMicrotasks();
    expect(handler).toHaveBeenCalledTimes(2);
    expect(ref.isFetching()).toBe(false);

    // Next poll fires a full 1000ms after settlement (at t=2100).
    await vi.advanceTimersByTimeAsync(999);
    expect(handler).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(1);
    expect(handler).toHaveBeenCalledTimes(3);
  });

  it('continues polling on the same interval after a handler rejection and recovers when a later fetch succeeds', async () => {
    const { query, handler, calls } = polledQueuedQuery<Task[]>({ pollIntervalMs: 1000 });
    const { ref } = mountQuery(query);

    const failure = new Error('network down');
    calls[0].reject(failure);
    await flushMicrotasks();

    expect(ref.status()).toBe('error');
    expect(ref.error()).toBe(failure);

    await vi.advanceTimersByTimeAsync(999);
    expect(handler).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);
    expect(handler).toHaveBeenCalledTimes(2);

    calls[1].resolve([{ id: '1', title: 'recovered' }]);
    await flushMicrotasks();

    expect(ref.status()).toBe('success');
    expect(ref.error()).toBeUndefined();
    expect(ref.data()).toEqual([{ id: '1', title: 'recovered' }]);

    await vi.advanceTimersByTimeAsync(1000);
    expect(handler).toHaveBeenCalledTimes(3);
  });

  it('continues polling on the same interval after a SchemaValidationError and recovers when a later fetch succeeds', async () => {
    const calls: ReturnType<typeof deferred<unknown>>[] = [];
    const handler = vi.fn(() => {
      const call = deferred<unknown>();
      calls.push(call);
      return call.promise;
    });
    const query = defineQuery({
      handler,
      schema: TaskSchema,
      pollIntervalMs: 1000,
    });

    const { ref } = mountQuery(query);

    calls[0].resolve({ id: 123 });
    await flushMicrotasks();
    expect(ref.status()).toBe('error');
    expect(ref.error()).toBeInstanceOf(SchemaValidationError);

    await vi.advanceTimersByTimeAsync(999);
    expect(handler).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);
    expect(handler).toHaveBeenCalledTimes(2);

    calls[1].resolve({ id: '1', title: 'valid' });
    await flushMicrotasks();
    expect(ref.status()).toBe('success');
    expect(ref.error()).toBeUndefined();
    expect(ref.data()).toEqual({ id: '1', title: 'valid' });
  });

  it('stops polling immediately when active subscribers drop to zero, and resumes when a new subscriber mounts', async () => {
    const { query, handler, calls } = polledQueuedQuery<Task[]>({ pollIntervalMs: 1000 });
    const first = mountQuery(query);
    const second = mountQuery(query);

    expect(handler).toHaveBeenCalledTimes(1);
    calls[0].resolve([{ id: '1', title: 'v1' }]);
    await flushMicrotasks();

    // Destroying one of two subscribers keeps polling active.
    first.fixture.destroy();
    await vi.advanceTimersByTimeAsync(1000);
    expect(handler).toHaveBeenCalledTimes(2);
    calls[1].resolve([{ id: '1', title: 'v2' }]);
    await flushMicrotasks();

    // Dropping to zero subscribers clears the poll timer immediately.
    second.fixture.destroy();
    expect(vi.getTimerCount()).toBe(0);

    await vi.advanceTimersByTimeAsync(5000);
    expect(handler).toHaveBeenCalledTimes(2);

    // Re-subscribing after the interval has elapsed catches up immediately and resumes polling.
    const third = mountQuery(query);
    expect(handler).toHaveBeenCalledTimes(3);
    calls[2].resolve([{ id: '1', title: 'v3' }]);
    await flushMicrotasks();
    expect(third.ref.data()).toEqual([{ id: '1', title: 'v3' }]);

    await vi.advanceTimersByTimeAsync(1000);
    expect(handler).toHaveBeenCalledTimes(4);
  });

  it('stops polling immediately when an entry is evicted', async () => {
    TestBed.configureTestingModule({ providers: [provideGyro({ maxIdleEntries: 0 })] });
    const { query, handler, calls } = polledQueuedQuery<Task[]>({ pollIntervalMs: 1000 });
    const { fixture } = mountQuery(query);

    calls[0].resolve([{ id: '1', title: 'v1' }]);
    await flushMicrotasks();

    fixture.destroy();
    await flushMicrotasks();
    expect(vi.getTimerCount()).toBe(0);

    await vi.advanceTimersByTimeAsync(5000);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('stops polling immediately when injectGyro().reset() is called', async () => {
    const { query, handler, calls } = polledQueuedQuery<Task[]>({ pollIntervalMs: 1000 });
    const { ref } = mountQuery(query);
    const gyro = TestBed.runInInjectionContext(() => injectGyro());

    calls[0].resolve([{ id: '1', title: 'v1' }]);
    await flushMicrotasks();
    expect(vi.getTimerCount()).toBe(1);

    gyro.reset();
    await flushMicrotasks();
    expect(vi.getTimerCount()).toBe(0);
    expect(ref.status()).toBe('idle');

    await vi.advanceTimersByTimeAsync(5000);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it.each([
    { when: 'the next poll is waiting', running: false },
    { when: 'a poll is running', running: true },
  ])(
    'stops polling when the app is destroyed while $when, even for a component left undestroyed',
    async ({ running }) => {
      const { query, handler, calls } = polledQueuedQuery<Task[]>({ pollIntervalMs: 1000 });
      @Component({ selector: 'lib-left-behind-host', template: '' })
      class Host {
        readonly query = injectQuery(query);
      }
      const app = await createApplication({ providers: [provideZonelessChangeDetection()] });
      // Created by hand and never attached to the app, so destroying the app does not destroy it.
      const host = createComponent(Host, { environmentInjector: app.injector });
      host.changeDetectorRef.detectChanges();
      calls[0].resolve([{ id: '1', title: 'v1' }]);
      await flushMicrotasks();
      if (running) await vi.advanceTimersByTimeAsync(1000);
      const requests = handler.mock.calls.length;
      expect(requests).toBe(running ? 2 : 1);

      app.destroy();
      if (running) calls[1].resolve([{ id: '1', title: 'v2' }]);
      await flushMicrotasks();

      await vi.advanceTimersByTimeAsync(5000);
      expect(handler).toHaveBeenCalledTimes(requests);
    },
  );

  it('schedules no poll timers and runs no fetches on the server platform (SSR)', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });
    const { query, handler } = polledQueuedQuery<Task[]>({ pollIntervalMs: 100 });
    const { ref } = mountQuery(query);

    expect(handler).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);

    await vi.advanceTimersByTimeAsync(5000);
    expect(handler).not.toHaveBeenCalled();
    expect(ref.status()).toBe('pending');
  });
});

function polledQueuedQueryByArgs<TArgs, TData>(options: { pollIntervalMs?: number } = {}) {
  const calls: { args: TArgs; call: ReturnType<typeof deferred<TData>> }[] = [];
  const handler = vi.fn((args: TArgs) => {
    const call = deferred<TData>();
    calls.push({ args, call });
    return call.promise;
  });
  const query = defineQuery({
    handler,
    pollIntervalMs: options.pollIntervalMs,
  });
  return { query, handler, calls };
}

function mountQueryWithOptions<TData>(def: QueryDefinition<void, TData>, options?: QueryOptions) {
  @Component({ selector: 'lib-poll-options-host', template: '' })
  class Host {
    readonly query = injectQuery(def, options);
  }
  const fixture = TestBed.createComponent(Host);
  fixture.detectChanges();
  return { fixture, ref: fixture.componentInstance.query };
}

function mountQueryWithArgsAndOptions<TArgs, TData>(
  def: QueryDefinition<TArgs, TData>,
  initial: NoInfer<TArgs> | typeof SKIP,
  options?: QueryOptions,
) {
  const args = signal<TArgs | typeof SKIP>(initial);
  @Component({ selector: 'lib-poll-args-options-host', template: '' })
  class Host {
    readonly query = injectQuery(def, args, options);
  }
  const fixture = TestBed.createComponent(Host);
  fixture.detectChanges();
  const setArgs = (next: NoInfer<TArgs> | typeof SKIP) => {
    args.set(next);
    fixture.detectChanges();
  };
  return { fixture, ref: fixture.componentInstance.query, setArgs, args };
}

describe('injectQuery polling overrides, reactive intervals, and shortest-interval sharing', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('exports QueryOptions and infers types for defineQuery, zero-arg, zero-arg with SKIP, and parameterized injectQuery calls with options', async () => {
    expectTypeOf<QueryOptions['pollIntervalMs']>().toEqualTypeOf<
      number | false | undefined | (() => number | false | undefined)
    >();

    const directPolled = defineQuery({
      handler: () => Promise.resolve<Task[]>([]),
      pollIntervalMs: 1000,
    });
    const factoryPolled = defineQuery(() => ({
      handler: (_id: string) => Promise.resolve<unknown>({}),
      schema: TaskSchema,
      pollIntervalMs: 2000,
    }));
    expectTypeOf(directPolled).toEqualTypeOf<QueryDefinition<void, Task[]>>();
    expectTypeOf(factoryPolled).toEqualTypeOf<
      QueryDefinition<string, typeof TaskSchema.infer>
    >();

    const { query: list, calls: listCalls } = polledQueuedQuery<Task[]>({});
    const { query: byId, calls: byIdCalls } = polledQueuedQueryByArgs<string, Task>({});

    const zeroArgEnabled = signal(false);
    const taskId = signal<string | typeof SKIP>('1');
    const interval = signal<number | false | undefined>(500);

    @Component({ selector: 'lib-poll-types-host', template: '' })
    class Host {
      readonly all = injectQuery(list, { pollIntervalMs: 1000 });
      readonly skippedZeroArg = injectQuery(list, () => (zeroArgEnabled() ? undefined : SKIP), {
        pollIntervalMs: 400,
      });
      readonly detail = injectQuery(byId, taskId, { pollIntervalMs: interval });
    }

    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const host = fixture.componentInstance;

    expectTypeOf(host.all.data).toEqualTypeOf<Signal<Task[] | undefined>>();
    expectTypeOf(host.skippedZeroArg.data).toEqualTypeOf<Signal<Task[] | undefined>>();
    expectTypeOf(host.detail.data).toEqualTypeOf<Signal<Task | undefined>>();
    void (() => {
      // @ts-expect-error parameterized query requires args before options
      injectQuery(byId, { pollIntervalMs: 1000 });
    });

    expect(host.skippedZeroArg.status()).toBe('idle');
    listCalls[0].resolve([{ id: '1', title: 'v1' }]);
    byIdCalls[0].call.resolve({ id: '1', title: 't1' });
    await flushMicrotasks();

    // Enabling the zero-arg SKIP query attaches it with its 400ms interval (shorter than 1000ms).
    zeroArgEnabled.set(true);
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(399);
    expect(listCalls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(listCalls).toHaveLength(2);

    // Parameterized query polls at 500ms.
    await vi.advanceTimersByTimeAsync(99);
    expect(byIdCalls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(byIdCalls).toHaveLength(2);
    expect(byIdCalls[1].args).toBe('1');
  });

  it('enables polling via injectQuery options on both zero-arg and parameterized queries without a defineQuery default', async () => {
    const zero = polledQueuedQuery<Task[]>({});
    const param = polledQueuedQueryByArgs<string, Task>({});

    mountQueryWithOptions(zero.query, { pollIntervalMs: 600 });
    mountQueryWithArgsAndOptions(param.query, 'a', { pollIntervalMs: 800 });

    zero.calls[0].resolve([{ id: '1', title: 'z1' }]);
    param.calls[0].call.resolve({ id: 'a', title: 'p1' });
    await flushMicrotasks();

    await vi.advanceTimersByTimeAsync(599);
    expect(zero.handler).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(zero.handler).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(199);
    expect(param.handler).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(param.handler).toHaveBeenCalledTimes(2);
  });

  it('overrides a defineQuery default pollIntervalMs with a slower static interval at injectQuery', async () => {
    const { query, handler, calls } = polledQueuedQuery<Task[]>({ pollIntervalMs: 500 });
    mountQueryWithOptions(query, { pollIntervalMs: 1500 });

    calls[0].resolve([{ id: '1', title: 'v1' }]);
    await flushMicrotasks();

    await vi.advanceTimersByTimeAsync(1499);
    expect(handler).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(handler).toHaveBeenCalledTimes(2);
  });

  it('disables polling with pollIntervalMs: false even when defineQuery sets a default', async () => {
    const { query, handler, calls } = polledQueuedQuery<Task[]>({ pollIntervalMs: 1000 });
    const { ref } = mountQueryWithOptions(query, { pollIntervalMs: false });

    expect(handler).toHaveBeenCalledTimes(1);
    calls[0].resolve([{ id: '1', title: 'v1' }]);
    await flushMicrotasks();
    expect(ref.status()).toBe('success');

    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('inherits defineQuery pollIntervalMs when injectQuery passes pollIntervalMs: undefined', async () => {
    const { query, handler, calls } = polledQueuedQuery<Task[]>({ pollIntervalMs: 1000 });
    mountQueryWithOptions(query, { pollIntervalMs: undefined });

    calls[0].resolve([{ id: '1', title: 'v1' }]);
    await flushMicrotasks();

    await vi.advanceTimersByTimeAsync(999);
    expect(handler).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(handler).toHaveBeenCalledTimes(2);
  });

  it.each([0, -1, -100, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])(
    'treats non-positive or non-finite pollIntervalMs (%s) at injectQuery as disabled even when defineQuery sets a default',
    async (invalidInterval) => {
      const { query, handler, calls } = polledQueuedQuery<Task[]>({ pollIntervalMs: 1000 });
      mountQueryWithOptions(query, { pollIntervalMs: invalidInterval });

      calls[0].resolve([{ id: '1', title: 'v1' }]);
      await flushMicrotasks();

      expect(vi.getTimerCount()).toBe(0);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(handler).toHaveBeenCalledTimes(1);
    },
  );

  it('reacts live to a signal or getter pollIntervalMs to enable, disable, and change cadence without recreating the component', async () => {
    const { query, handler, calls } = polledQueuedQuery<Task[]>({ pollIntervalMs: 2000 });
    const interval = signal<number | false | undefined>(false);

    const { fixture } = mountQueryWithOptions(query, { pollIntervalMs: () => interval() });

    calls[0].resolve([{ id: '1', title: 'v1' }]);
    await flushMicrotasks();
    expect(vi.getTimerCount()).toBe(0);

    // Enable at 1000ms after 100ms elapsed -> waits remaining 900ms.
    await vi.advanceTimersByTimeAsync(100);
    interval.set(1000);
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(899);
    expect(handler).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(handler).toHaveBeenCalledTimes(2);
    calls[1].resolve([{ id: '1', title: 'v2' }]);
    await flushMicrotasks();

    // Update to faster 300ms cadence -> polls in 300ms.
    interval.set(300);
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(299);
    expect(handler).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(handler).toHaveBeenCalledTimes(3);
    calls[2].resolve([{ id: '1', title: 'v3' }]);
    await flushMicrotasks();

    // Switch to undefined -> inherits defineQuery default (2000ms).
    interval.set(undefined);
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(1999);
    expect(handler).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(1);
    expect(handler).toHaveBeenCalledTimes(4);
    calls[3].resolve([{ id: '1', title: 'v4' }]);
    await flushMicrotasks();

    // Disable with false -> clears timer immediately.
    interval.set(false);
    fixture.detectChanges();
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(handler).toHaveBeenCalledTimes(4);
  });

  it('uses the shortest active interval across multiple subscribers sharing a Cache Entry', async () => {
    const { query, handler, calls } = polledQueuedQuery<Task[]>({ pollIntervalMs: 3000 });

    mountQueryWithOptions(query, { pollIntervalMs: false });
    mountQueryWithOptions(query, { pollIntervalMs: 1500 });
    mountQueryWithOptions(query, { pollIntervalMs: 500 });

    expect(handler).toHaveBeenCalledTimes(1);
    calls[0].resolve([{ id: '1', title: 'v1' }]);
    await flushMicrotasks();

    await vi.advanceTimersByTimeAsync(499);
    expect(handler).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(handler).toHaveBeenCalledTimes(2);
  });

  it('immediately recalculates to the next shortest active interval (or stops polling) when the fastest subscriber unmounts', async () => {
    const { query, handler, calls } = polledQueuedQuery<Task[]>({});

    const slow = mountQueryWithOptions(query, { pollIntervalMs: 2000 });
    const fast = mountQueryWithOptions(query, { pollIntervalMs: 500 });

    calls[0].resolve([{ id: '1', title: 'v1' }]);
    await flushMicrotasks();

    // At t=300, fast subscriber unmounts -> recalculates to slow (2000ms, remaining 1700ms).
    await vi.advanceTimersByTimeAsync(300);
    fast.fixture.destroy();

    await vi.advanceTimersByTimeAsync(1699);
    expect(handler).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(handler).toHaveBeenCalledTimes(2);
    calls[1].resolve([{ id: '1', title: 'v2' }]);
    await flushMicrotasks();

    // Mount a non-polling subscriber and destroy slow -> polling stops immediately.
    mountQueryWithOptions(query, { pollIntervalMs: false });
    slow.fixture.destroy();
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(handler).toHaveBeenCalledTimes(2);
  });

  it('immediately recalculates the entry interval when the fastest subscriber switches args or moves to SKIP', async () => {
    const { query, calls } = polledQueuedQueryByArgs<string, Task>({});

    mountQueryWithArgsAndOptions(query, '1', { pollIntervalMs: 2000 });
    const fast = mountQueryWithArgsAndOptions(query, '1', { pollIntervalMs: 500 });

    expect(calls).toHaveLength(1);
    calls[0].call.resolve({ id: '1', title: 'v1' });
    await flushMicrotasks();

    // At t=300, fast switches from '1' to '2' -> entry '1' falls back to 2000ms (remaining 1700ms).
    await vi.advanceTimersByTimeAsync(300);
    fast.setArgs('2');
    expect(calls).toHaveLength(2);
    expect(calls[1].args).toBe('2');
    calls[1].call.resolve({ id: '2', title: 't2' });
    await flushMicrotasks();

    // Entry '2' polls at 500ms (at t=800); entry '1' does NOT poll at t=500.
    await vi.advanceTimersByTimeAsync(500);
    expect(calls.filter((c) => c.args === '1')).toHaveLength(1);
    expect(calls.filter((c) => c.args === '2')).toHaveLength(2);
    calls[2].call.resolve({ id: '2', title: 't2-v2' });
    await flushMicrotasks();

    // Fast moves to SKIP -> entry '2' has no subscribers and stops polling; entry '1' still polls at t=2000.
    fast.setArgs(SKIP);
    await vi.advanceTimersByTimeAsync(1199);
    expect(calls.filter((c) => c.args === '1')).toHaveLength(1);
    expect(calls.filter((c) => c.args === '2')).toHaveLength(2);

    await vi.advanceTimersByTimeAsync(1);
    expect(calls.filter((c) => c.args === '1')).toHaveLength(2);
    expect(calls.filter((c) => c.args === '2')).toHaveLength(2);
  });

  it('immediately recalculates the entry interval when the fastest subscriber slows or disables its reactive pollIntervalMs', async () => {
    const { query, handler, calls } = polledQueuedQuery<Task[]>({});
    const fastInterval = signal<number | false>(500);

    mountQueryWithOptions(query, { pollIntervalMs: 2000 });
    const fast = mountQueryWithOptions(query, { pollIntervalMs: fastInterval });

    calls[0].resolve([{ id: '1', title: 'v1' }]);
    await flushMicrotasks();

    // At t=300, fast slows to 3000ms -> 2000ms becomes shortest (remaining 1700ms).
    await vi.advanceTimersByTimeAsync(300);
    fastInterval.set(3000);
    fast.fixture.detectChanges();

    await vi.advanceTimersByTimeAsync(1699);
    expect(handler).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(handler).toHaveBeenCalledTimes(2);
    calls[1].resolve([{ id: '1', title: 'v2' }]);
    await flushMicrotasks();

    // Fast sets to 400ms then disables at t=200 -> 2000ms remains active (remaining 1800ms).
    fastInterval.set(400);
    fast.fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(200);
    fastInterval.set(false);
    fast.fixture.detectChanges();

    await vi.advanceTimersByTimeAsync(1799);
    expect(handler).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(handler).toHaveBeenCalledTimes(3);
  });

  it('schedules a remaining-time tick when joining a warm entry with polling enabled and not yet overdue', async () => {
    const { query, handler, calls } = polledQueuedQuery<Task[]>({});

    // Non-polling subscriber warms the entry at t=0.
    mountQuery(query);
    calls[0].resolve([{ id: '1', title: 'v1' }]);
    await flushMicrotasks();

    // At t=600, a subscriber with 1000ms polling joins -> remaining = 400ms.
    await vi.advanceTimersByTimeAsync(600);
    mountQueryWithOptions(query, { pollIntervalMs: 1000 });
    expect(handler).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(399);
    expect(handler).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(handler).toHaveBeenCalledTimes(2);
  });

  it('refetches immediately when joining a warm entry with polling enabled and already overdue', async () => {
    const { query, handler, calls } = polledQueuedQuery<Task[]>({});

    // Non-polling subscriber warms the entry at t=0.
    mountQuery(query);
    calls[0].resolve([{ id: '1', title: 'v1' }]);
    await flushMicrotasks();

    // At t=1200, a subscriber with 1000ms polling joins -> remaining = -200 <= 0 -> immediate refetch.
    await vi.advanceTimersByTimeAsync(1200);
    mountQueryWithOptions(query, { pollIntervalMs: 1000 });
    expect(handler).toHaveBeenCalledTimes(2);
  });

  it('waits only the remaining time when shortening the active interval before overdue, and refetches immediately when shortening makes it overdue', async () => {
    const { query, handler, calls } = polledQueuedQuery<Task[]>({});
    const interval = signal<number>(2000);

    const { fixture } = mountQueryWithOptions(query, { pollIntervalMs: interval });

    calls[0].resolve([{ id: '1', title: 'v1' }]);
    await flushMicrotasks();

    // At t=600, shorten 2000ms -> 1000ms -> remaining = 400ms.
    await vi.advanceTimersByTimeAsync(600);
    interval.set(1000);
    fixture.detectChanges();
    expect(handler).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(399);
    expect(handler).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(handler).toHaveBeenCalledTimes(2);

    calls[1].resolve([{ id: '1', title: 'v2' }]);
    await flushMicrotasks();

    // Reset interval to 2000ms, wait 1200ms, then shorten to 1000ms -> remaining = -200 <= 0 -> immediate refetch.
    interval.set(2000);
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(1200);
    expect(handler).toHaveBeenCalledTimes(2);

    interval.set(1000);
    fixture.detectChanges();
    expect(handler).toHaveBeenCalledTimes(3);
  });
});

describe('hidden-tab pause and visible-tab catch-up', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  function createVisibilityController() {
    const doc = TestBed.inject(DOCUMENT);
    let state: DocumentVisibilityState = 'visible';
    vi.spyOn(doc, 'visibilityState', 'get').mockImplementation(() => state);
    const setVisibility = (next: DocumentVisibilityState) => {
      state = next;
      doc.dispatchEvent(new Event('visibilitychange'));
    };
    return { doc, setVisibility };
  }

  it('pauses all active poll timers when document.visibilityState transitions to hidden and fires no poll fetches while hidden', async () => {
    const { setVisibility } = createVisibilityController();
    const fast = polledQueuedQuery<Task[]>({ pollIntervalMs: 500 });
    const slow = polledQueuedQuery<Task[]>({ pollIntervalMs: 1000 });

    mountQuery(fast.query);
    mountQuery(slow.query);

    fast.calls[0].resolve([{ id: '1', title: 'f1' }]);
    slow.calls[0].resolve([{ id: '1', title: 's1' }]);
    await flushMicrotasks();
    expect(vi.getTimerCount()).toBe(2);

    await vi.advanceTimersByTimeAsync(200);
    setVisibility('hidden');
    expect(vi.getTimerCount()).toBe(0);

    await vi.advanceTimersByTimeAsync(10_000);
    expect(fast.handler).toHaveBeenCalledTimes(1);
    expect(slow.handler).toHaveBeenCalledTimes(1);
  });

  it('does not schedule a poll timer when an in-flight fetch settles while the tab is hidden', async () => {
    const { setVisibility } = createVisibilityController();
    const { query, handler, calls } = polledQueuedQuery<Task[]>({ pollIntervalMs: 1000 });

    mountQuery(query);
    expect(handler).toHaveBeenCalledTimes(1);

    setVisibility('hidden');
    calls[0].resolve([{ id: '1', title: 'v1' }]);
    await flushMicrotasks();
    expect(vi.getTimerCount()).toBe(0);

    await vi.advanceTimersByTimeAsync(5000);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('waits only the remaining time when returning to visible before the interval has elapsed since lastSettledAt', async () => {
    const { setVisibility } = createVisibilityController();
    const { query, handler, calls } = polledQueuedQuery<Task[]>({ pollIntervalMs: 1000 });

    mountQuery(query);
    calls[0].resolve([{ id: '1', title: 'v1' }]);
    await flushMicrotasks();

    // Hide at t=300, return to visible at t=700 -> remaining = 1000 - 700 = 300ms.
    await vi.advanceTimersByTimeAsync(300);
    setVisibility('hidden');
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(400);
    setVisibility('visible');

    expect(handler).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(1);

    await vi.advanceTimersByTimeAsync(299);
    expect(handler).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);
    expect(handler).toHaveBeenCalledTimes(2);

    calls[1].resolve([{ id: '1', title: 'v2' }]);
    await flushMicrotasks();

    await vi.advanceTimersByTimeAsync(1000);
    expect(handler).toHaveBeenCalledTimes(3);
  });

  it('refetches immediately when returning to visible after the interval has elapsed (overdue) and resumes fixed-delay cadence after settlement', async () => {
    const { setVisibility } = createVisibilityController();
    const { query, handler, calls } = polledQueuedQuery<Task[]>({ pollIntervalMs: 1000 });

    mountQuery(query);
    calls[0].resolve([{ id: '1', title: 'v1' }]);
    await flushMicrotasks();

    // Hide at t=300, stay hidden until t=1500 (overdue by 500ms).
    await vi.advanceTimersByTimeAsync(300);
    setVisibility('hidden');
    await vi.advanceTimersByTimeAsync(1200);
    expect(handler).toHaveBeenCalledTimes(1);

    setVisibility('visible');
    expect(handler).toHaveBeenCalledTimes(2);

    // Settlement takes 200ms -> next poll fires 1000ms after settlement.
    await vi.advanceTimersByTimeAsync(200);
    calls[1].resolve([{ id: '1', title: 'v2' }]);
    await flushMicrotasks();

    await vi.advanceTimersByTimeAsync(999);
    expect(handler).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(1);
    expect(handler).toHaveBeenCalledTimes(3);
  });

  it('leaves non-polling queries and pollIntervalMs: false queries unaffected by visibility transitions', async () => {
    const { setVisibility } = createVisibilityController();
    const polling = polledQueuedQuery<Task[]>({ pollIntervalMs: 1000 });
    const plain = polledQueuedQuery<Task[]>({});
    const disabled = polledQueuedQuery<Task[]>({ pollIntervalMs: 1000 });

    mountQuery(polling.query);
    mountQuery(plain.query);
    mountQueryWithOptions(disabled.query, { pollIntervalMs: false });

    polling.calls[0].resolve([{ id: '1', title: 'p1' }]);
    plain.calls[0].resolve([{ id: '1', title: 'n1' }]);
    disabled.calls[0].resolve([{ id: '1', title: 'd1' }]);
    await flushMicrotasks();

    setVisibility('hidden');
    await vi.advanceTimersByTimeAsync(5000);
    setVisibility('visible');

    expect(polling.handler).toHaveBeenCalledTimes(2);
    expect(plain.handler).toHaveBeenCalledTimes(1);
    expect(disabled.handler).toHaveBeenCalledTimes(1);
  });

  it('registers at most one visibilitychange listener per root injector on DOCUMENT and removes it on root injector destruction', async () => {
    const doc = TestBed.inject(DOCUMENT);
    const addSpy = vi.spyOn(doc, 'addEventListener');
    const removeSpy = vi.spyOn(doc, 'removeEventListener');

    const first = polledQueuedQuery<Task[]>({ pollIntervalMs: 1000 });
    const second = polledQueuedQuery<Task[]>({ pollIntervalMs: 500 });

    mountQuery(first.query);
    mountQuery(second.query);
    mountQuery(first.query);

    const visibilityAdds = addSpy.mock.calls.filter(([event]) => event === 'visibilitychange');
    expect(visibilityAdds).toHaveLength(1);
    const registeredListener = visibilityAdds[0][1];

    TestBed.resetTestingModule();

    const visibilityRemoves = removeSpy.mock.calls.filter(
      ([event, listener]) => event === 'visibilitychange' && listener === registeredListener,
    );
    expect(visibilityRemoves).toHaveLength(1);
  });

  it('registers no visibilitychange listener on the server platform (SSR)', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });
    const doc = TestBed.inject(DOCUMENT);
    const addSpy = vi.spyOn(doc, 'addEventListener');

    const { query } = polledQueuedQuery<Task[]>({ pollIntervalMs: 1000 });
    mountQuery(query);

    const visibilityAdds = addSpy.mock.calls.filter(([event]) => event === 'visibilitychange');
    expect(visibilityAdds).toHaveLength(0);
  });
});
