import {
  createEnvironmentInjector,
  EnvironmentInjector,
  inject,
  Injectable,
  PLATFORM_ID,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { type } from 'arktype';
import {
  defineChannel,
  type ChannelControls,
  type ChannelDefinition,
  type ChannelEventContext,
} from './channel';
import { provideGyro } from './config';
import { injectGyro, type GyroHandle } from './inject-gyro';
import { SKIP } from './inject-query';
import { ɵGYRO_CHANNEL_INTERCEPTOR, type ɵGyroChannelInterceptor } from './interceptor';
import { defineQuery } from './query';
import { deferred, mountQuery, mountWithArgs, queuedQuery, queuedQueryByArgs } from './spec-helpers';
import { defineTag, invalidationOnly, type Tag } from './tag';

interface Task {
  id: string;
  title: string;
}

type TaskEvent =
  | { type: 'invalidated'; id: string }
  | { type: 'updated'; task: Task }
  | { type: 'all' };

const tasksTag = defineTag('tasks');
const taskByIdTag = defineTag((id: string) => `task:${id}`);
const summaryTag = defineTag('summary');

/** Flushes pending microtasks and 0ms framework timers without advancing fake time. */
function flushMicrotasks() {
  return vi.advanceTimersByTimeAsync(0);
}

/** Builds a controllable channel recording connect/cleanup calls and exposing its active controls. */
function controllableChannel<TEvent = TaskEvent>(options: {
  onEvent: (event: TEvent, ctx: ChannelEventContext) => void;
  coalesceMs?: number;
  reconnectTags?: readonly Tag[];
  setupFactory?: boolean;
  onSetup?: () => void;
  omitCleanup?: boolean;
}) {
  let latestControls: ChannelControls<TEvent> | undefined;
  const allControls: ChannelControls<TEvent>[] = [];
  const cleanups: ReturnType<typeof vi.fn<() => void>>[] = [];
  const connect = vi.fn((controls: ChannelControls<TEvent>) => {
    latestControls = controls;
    allControls.push(controls);
    if (options.omitCleanup) return undefined;
    const cleanup = vi.fn();
    cleanups.push(cleanup);
    return cleanup;
  });
  const buildConfig = () => {
    options.onSetup?.();
    return {
      connect,
      onEvent: options.onEvent,
      coalesceMs: options.coalesceMs,
      reconnectTags: options.reconnectTags,
    };
  };
  const channel = options.setupFactory ? defineChannel(buildConfig) : defineChannel(buildConfig());
  return {
    channel,
    connect,
    cleanups,
    allControls,
    get controls(): ChannelControls<TEvent> {
      if (!latestControls) throw new Error('Channel has not connected yet');
      return latestControls;
    },
  };
}

describe('defineChannel — direct config, Setup Factory, and type inference', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('infers event types across direct configs, explicit generics, and Setup Factories', () => {
    const fromConnect = defineChannel({
      connect: ({ emit, reconnect }: ChannelControls<TaskEvent>) => {
        expectTypeOf(emit).toEqualTypeOf<(event: TaskEvent) => void>();
        expectTypeOf(reconnect).toEqualTypeOf<() => void>();
        return () => undefined;
      },
      onEvent: (event, ctx) => {
        expectTypeOf(event).toEqualTypeOf<TaskEvent>();
        expectTypeOf(ctx).toEqualTypeOf<ChannelEventContext>();
      },
    });
    expectTypeOf(fromConnect).toEqualTypeOf<ChannelDefinition<TaskEvent>>();

    const fromOnEvent = defineChannel({
      onEvent: (event: { id: string }, ctx) => {
        expectTypeOf(event).toEqualTypeOf<{ id: string }>();
        expectTypeOf(ctx).toEqualTypeOf<ChannelEventContext>();
      },
      connect: ({ emit }) => {
        expectTypeOf(emit).toEqualTypeOf<(event: { id: string }) => void>();
      },
    });
    expectTypeOf(fromOnEvent).toEqualTypeOf<ChannelDefinition<{ id: string }>>();

    const fromGeneric = defineChannel<number>({
      connect: ({ emit }) => {
        expectTypeOf(emit).toEqualTypeOf<(event: number) => void>();
      },
      onEvent: (event) => {
        expectTypeOf(event).toEqualTypeOf<number>();
      },
    });
    expectTypeOf(fromGeneric).toEqualTypeOf<ChannelDefinition<number>>();

    const fromFactory = defineChannel(() => ({
      connect: ({ emit }: ChannelControls<string>) => {
        expectTypeOf(emit).toEqualTypeOf<(event: string) => void>();
      },
      onEvent: (event) => {
        expectTypeOf(event).toEqualTypeOf<string>();
      },
    }));
    expectTypeOf(fromFactory).toEqualTypeOf<ChannelDefinition<string>>();

    // Heterogeneous ChannelDefinition<TEvent> instances are assignable to provideGyro({ channels }) without casts.
    const providers = provideGyro({
      channels: [fromConnect, fromOnEvent, fromGeneric, fromFactory],
    });
    expect(providers).toBeDefined();
  });

  it('runs a Setup Factory lazily once per root injector with Angular DI access via inject()', async () => {
    @Injectable({ providedIn: 'root' })
    class StreamConfig {
      readonly url = '/api/events';
    }

    const setupSpy = vi.fn();
    const receivedUrls: string[] = [];
    let activeControls: ChannelControls<{ id: string }> | undefined;

    const channel = defineChannel(() => {
      const cfg = inject(StreamConfig);
      setupSpy();
      return {
        connect: (controls: ChannelControls<{ id: string }>) => {
          receivedUrls.push(cfg.url);
          activeControls = controls;
          return () => undefined;
        },
        onEvent: (event, ctx) => {
          ctx.invalidate(taskByIdTag(event.id));
        },
        coalesceMs: 0,
      };
    });

    TestBed.configureTestingModule({ providers: [provideGyro({ channels: [channel] })] });
    // Setup Factory must NOT run before first active query subscriber.
    expect(setupSpy).not.toHaveBeenCalled();

    const list = queuedQuery<Task>([taskByIdTag('1')]);
    const host1 = mountQuery(list.query);
    expect(setupSpy).toHaveBeenCalledTimes(1);
    expect(receivedUrls).toEqual(['/api/events']);

    list.calls[0].resolve({ id: '1', title: 'v1' });
    await flushMicrotasks();

    activeControls?.emit({ id: '1' });
    expect(list.handler).toHaveBeenCalledTimes(2);
    list.calls[1].resolve({ id: '1', title: 'v2' });
    await flushMicrotasks();
    expect(host1.ref.data()).toEqual({ id: '1', title: 'v2' });

    // Resetting and re-subscribing reconnects WITHOUT re-running the Setup Factory.
    TestBed.runInInjectionContext(() => injectGyro().reset());
    host1.fixture.destroy();
    const host2 = mountQuery(list.query);
    expect(setupSpy).toHaveBeenCalledTimes(1);
    expect(receivedUrls).toEqual(['/api/events', '/api/events']);
    host2.fixture.destroy();

    // A separate root injector invokes the Setup Factory once for its own injector.
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideGyro({ channels: [channel] })] });
    const host3 = mountQuery(list.query);
    expect(setupSpy).toHaveBeenCalledTimes(2);
    host3.fixture.destroy();
  });

  it('handles connect callbacks that return void (no cleanup function)', () => {
    const ch = controllableChannel({ onEvent: () => undefined, omitCleanup: true });
    TestBed.configureTestingModule({ providers: [provideGyro({ channels: [ch.channel] })] });

    const list = queuedQuery<Task[]>([tasksTag()]);
    const { fixture } = mountQuery(list.query);
    expect(ch.connect).toHaveBeenCalledTimes(1);

    expect(() => TestBed.runInInjectionContext(() => injectGyro().reset())).not.toThrow();
    fixture.destroy();
  });
});

describe('Change Channel lifecycle — lazy connect, persistence, reset, root destroy, and SSR', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('connects lazily on 0->1 active query subscriber, stays connected across route swaps, and connects multiple channels once', async () => {
    const chA = controllableChannel<string>({
      onEvent: (_e, ctx) => ctx.invalidate(tasksTag()),
      coalesceMs: 0,
    });
    const chB = controllableChannel<number>({
      onEvent: (_e, ctx) => ctx.invalidate(summaryTag()),
      coalesceMs: 0,
    });

    // Passing chA twice must still connect it at most once per root injector.
    TestBed.configureTestingModule({
      providers: [provideGyro({ channels: [chA.channel, chB.channel, chA.channel] })],
    });

    const list = queuedQuery<Task[]>([tasksTag()]);
    const detail = queuedQueryByArgs<string, Task>((id) => [taskByIdTag(id)]);

    // Seeding cache via setQueryData with zero subscribers must NOT connect channels.
    TestBed.runInInjectionContext(() => injectGyro().setQueryData(list.query, []));
    expect(chA.connect).not.toHaveBeenCalled();
    expect(chB.connect).not.toHaveBeenCalled();

    // Mounting a SKIPped query must NOT connect channels.
    const skipped = mountWithArgs(detail.query, SKIP);
    expect(chA.connect).not.toHaveBeenCalled();
    expect(chB.connect).not.toHaveBeenCalled();

    // First active subscriber (0 -> 1) connects every registered channel once — even on a pre-seeded fresh entry.
    const hostA = mountQuery(list.query);
    expect(chA.connect).toHaveBeenCalledTimes(1);
    expect(chB.connect).toHaveBeenCalledTimes(1);

    // Additional subscribers (1 -> 2) do not reconnect.
    skipped.setArgs('1');
    expect(chA.connect).toHaveBeenCalledTimes(1);
    expect(chB.connect).toHaveBeenCalledTimes(1);

    // Unmounting all subscribers (route swap: 2 -> 1 -> 0) keeps channels connected.
    hostA.fixture.destroy();
    skipped.fixture.destroy();
    expect(chA.cleanups[0]).not.toHaveBeenCalled();
    expect(chB.cleanups[0]).not.toHaveBeenCalled();

    // Mounting a new subscriber after 0 keeps using the existing connection.
    const hostB = mountQuery(list.query);
    expect(chA.connect).toHaveBeenCalledTimes(1);
    expect(chB.connect).toHaveBeenCalledTimes(1);

    chA.controls.emit('refresh');
    expect(list.handler).toHaveBeenCalledTimes(1);
    list.calls[0].resolve([{ id: '1', title: 'from-chA' }]);
    await flushMicrotasks();
    expect(hostB.ref.data()).toEqual([{ id: '1', title: 'from-chA' }]);
  });

  it('disconnects active channels and cancels pending coalescing timers on reset(), ignores stale emits, and reconnects on next subscriber', async () => {
    const ch = controllableChannel<string>({
      onEvent: (_e, ctx) => ctx.invalidate(tasksTag()),
      coalesceMs: 50,
    });
    TestBed.configureTestingModule({ providers: [provideGyro({ channels: [ch.channel] })] });

    const list = queuedQuery<Task[]>([tasksTag()]);
    const host1 = mountQuery(list.query);
    list.calls[0].resolve([{ id: '1', title: 'v1' }]);
    await flushMicrotasks();
    expect(ch.connect).toHaveBeenCalledTimes(1);

    const firstControls = ch.controls;
    // Queue a coalesced burst that has not flushed yet.
    firstControls.emit('burst-1');
    firstControls.emit('burst-2');
    await vi.advanceTimersByTimeAsync(20);
    expect(list.handler).toHaveBeenCalledTimes(1);

    // reset() disconnects channel, invokes cleanup, and cancels the pending coalescing timer.
    TestBed.runInInjectionContext(() => injectGyro().reset());
    expect(ch.cleanups[0]).toHaveBeenCalledTimes(1);
    await flushMicrotasks();
    expect(vi.getTimerCount()).toBe(0);

    // Late emit/reconnect on the stale pre-reset controls must be ignored.
    firstControls.emit('late');
    firstControls.reconnect();
    expect(vi.getTimerCount()).toBe(0);

    // Mounting a new subscriber reconnects automatically; pre-reset burst must NEVER fire.
    const host2 = mountQuery(list.query);
    expect(ch.connect).toHaveBeenCalledTimes(2);
    expect(list.handler).toHaveBeenCalledTimes(2);
    list.calls[1].resolve([{ id: '1', title: 'post-reset' }]);
    await flushMicrotasks();

    await vi.advanceTimersByTimeAsync(200);
    expect(list.handler).toHaveBeenCalledTimes(2);
    expect(host2.ref.data()).toEqual([{ id: '1', title: 'post-reset' }]);

    // Destroying the old pre-reset component must not corrupt subscriber tracking or disconnect the live channel.
    host1.fixture.destroy();
    expect(ch.cleanups[1]).not.toHaveBeenCalled();

    // New controls work normally.
    ch.controls.emit('live');
    await vi.advanceTimersByTimeAsync(50);
    expect(list.handler).toHaveBeenCalledTimes(3);
  });

  it('reconnects after reset() when an existing ref re-attaches via ref.invalidate()', async () => {
    const ch = controllableChannel<string>({
      onEvent: (_e, ctx) => ctx.invalidate(tasksTag()),
      coalesceMs: 0,
    });
    TestBed.configureTestingModule({ providers: [provideGyro({ channels: [ch.channel] })] });

    const list = queuedQuery<Task[]>([tasksTag()]);
    const { ref } = mountQuery(list.query);
    list.calls[0].resolve([{ id: '1', title: 'v1' }]);
    await flushMicrotasks();
    expect(ch.connect).toHaveBeenCalledTimes(1);

    TestBed.runInInjectionContext(() => injectGyro().reset());
    expect(ch.cleanups[0]).toHaveBeenCalledTimes(1);

    ref.invalidate();
    expect(ch.connect).toHaveBeenCalledTimes(2);
    list.calls[1].resolve([{ id: '1', title: 'v2' }]);
    await flushMicrotasks();
    expect(ref.data()).toEqual([{ id: '1', title: 'v2' }]);
  });

  it('disconnects active channels and cancels pending coalescing timers when the root injector is destroyed', async () => {
    const ch = controllableChannel<string>({
      onEvent: (_e, ctx) => ctx.invalidate(tasksTag()),
      coalesceMs: 50,
    });
    const list = queuedQuery<Task[]>([tasksTag()]);

    // Destroying a root injector before any subscriber mounts is a safe no-op.
    const parent = TestBed.inject(EnvironmentInjector);
    const unusedRoot = createEnvironmentInjector([provideGyro({ channels: [ch.channel] })], parent);
    unusedRoot.destroy();
    expect(ch.connect).not.toHaveBeenCalled();

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideGyro({ channels: [ch.channel] })] });
    mountQuery(list.query);
    list.calls[0].resolve([{ id: '1', title: 'v1' }]);
    await flushMicrotasks();
    expect(ch.connect).toHaveBeenCalledTimes(1);

    ch.controls.emit('pending-before-destroy');
    expect(vi.getTimerCount()).toBe(1);

    TestBed.resetTestingModule();
    expect(ch.cleanups[0]).toHaveBeenCalledTimes(1);
    await flushMicrotasks();
    expect(vi.getTimerCount()).toBe(0);

    await vi.advanceTimersByTimeAsync(200);
    expect(list.handler).toHaveBeenCalledTimes(1);
  });

  it('accepts zero channels via omitted provideGyro, provideGyro(), and provideGyro({ channels: [] })', async () => {
    const list = queuedQuery<Task[]>([tasksTag()]);

    for (const providers of [[], [provideGyro()], [provideGyro({ channels: [] })]]) {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({ providers });
      const { ref, fixture } = mountQuery(list.query);
      const call = list.calls.at(-1);
      call?.resolve([{ id: '1', title: 'ok' }]);
      await flushMicrotasks();
      expect(ref.data()).toEqual([{ id: '1', title: 'ok' }]);
      fixture.destroy();
    }
  });

  it('is a complete no-op on the server platform (SSR): never runs Setup Factory, never connects, never schedules timers', async () => {
    const setupSpy = vi.fn();
    const ch = controllableChannel<string>({
      onEvent: (_e, ctx) => ctx.invalidate(tasksTag()),
      setupFactory: true,
      onSetup: setupSpy,
      coalesceMs: 50,
    });

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'server' },
        provideGyro({ channels: [ch.channel] }),
      ],
    });

    const list = queuedQuery<Task[]>([tasksTag()]);
    const { ref } = mountQuery(list.query);

    expect(setupSpy).not.toHaveBeenCalled();
    expect(ch.connect).not.toHaveBeenCalled();
    expect(list.handler).not.toHaveBeenCalled();
    expect(ref.status()).toBe('pending');
    expect(vi.getTimerCount()).toBe(0);

    await vi.advanceTimersByTimeAsync(1_000);
    expect(ch.connect).not.toHaveBeenCalled();
    expect(list.handler).not.toHaveBeenCalled();

    expect(() => TestBed.runInInjectionContext(() => injectGyro().reset())).not.toThrow();
  });

  it('runs every channel cleanup on disconnect: rethrows a single error directly and wraps multiple errors in AggregateError', () => {
    const firstError = new Error('channel A cleanup failed');
    const secondError = new Error('channel C cleanup failed');

    // (a) Single cleanup throwing rethrows that exact error while still running all other cleanups.
    const cleanupA1 = vi.fn(() => {
      throw firstError;
    });
    const cleanupB1 = vi.fn();
    const chA1 = defineChannel<string>({
      connect: () => cleanupA1,
      onEvent: () => undefined,
    });
    const chB1 = defineChannel<string>({
      connect: () => cleanupB1,
      onEvent: () => undefined,
    });

    TestBed.configureTestingModule({ providers: [provideGyro({ channels: [chA1, chB1] })] });
    const list = queuedQuery<Task[]>([tasksTag()]);
    const host1 = mountQuery(list.query);

    let caughtSingle: unknown;
    try {
      TestBed.runInInjectionContext(() => injectGyro().reset());
    } catch (err) {
      caughtSingle = err;
    }
    expect(caughtSingle).toBe(firstError);
    expect(cleanupA1).toHaveBeenCalledTimes(1);
    expect(cleanupB1).toHaveBeenCalledTimes(1);
    host1.fixture.destroy();

    // (b) Multiple cleanups throwing still run every cleanup and rethrow an AggregateError containing all errors.
    TestBed.resetTestingModule();
    const cleanupA2 = vi.fn(() => {
      throw firstError;
    });
    const cleanupB2 = vi.fn();
    const cleanupC2 = vi.fn(() => {
      throw secondError;
    });
    const chA2 = defineChannel<string>({
      connect: () => cleanupA2,
      onEvent: () => undefined,
    });
    const chB2 = defineChannel<string>({
      connect: () => cleanupB2,
      onEvent: () => undefined,
    });
    const chC2 = defineChannel<string>({
      connect: () => cleanupC2,
      onEvent: () => undefined,
    });

    TestBed.configureTestingModule({
      providers: [provideGyro({ channels: [chA2, chB2, chC2] })],
    });
    const host2 = mountQuery(list.query);

    let caughtMulti: unknown;
    try {
      TestBed.runInInjectionContext(() => injectGyro().reset());
    } catch (err) {
      caughtMulti = err;
    }
    expect(cleanupA2).toHaveBeenCalledTimes(1);
    expect(cleanupB2).toHaveBeenCalledTimes(1);
    expect(cleanupC2).toHaveBeenCalledTimes(1);
    expect(caughtMulti).toBeInstanceOf(AggregateError);
    if (caughtMulti instanceof AggregateError) {
      expect(caughtMulti.errors).toEqual([firstError, secondError]);
    }
    host2.fixture.destroy();
  });
});

describe('Change Channel coalescing and Trailing Refetch', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('coalesces a 10-event burst and duplicate tags over the default 50ms fixed window into 1 refetch', async () => {
    const ch = controllableChannel<TaskEvent>({
      onEvent: (event, ctx) => {
        if (event.type === 'invalidated') {
          ctx.invalidate(tasksTag(), taskByIdTag(event.id));
        }
      },
    });
    TestBed.configureTestingModule({ providers: [provideGyro({ channels: [ch.channel] })] });

    const list = queuedQuery<Task[]>([tasksTag()]);
    const detail = queuedQuery<Task>([tasksTag(), taskByIdTag('1')]);
    const listHost = mountQuery(list.query);
    const detailHost = mountQuery(detail.query);

    list.calls[0].resolve([{ id: '1', title: 'v1' }]);
    detail.calls[0].resolve({ id: '1', title: 'v1' });
    await flushMicrotasks();

    for (let i = 0; i < 10; i++) {
      ch.controls.emit({ type: 'invalidated', id: '1' });
    }

    await vi.advanceTimersByTimeAsync(49);
    expect(list.handler).toHaveBeenCalledTimes(1);
    expect(detail.handler).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);
    expect(list.handler).toHaveBeenCalledTimes(2);
    expect(detail.handler).toHaveBeenCalledTimes(2);

    list.calls[1].resolve([{ id: '1', title: 'v2' }]);
    detail.calls[1].resolve({ id: '1', title: 'v2' });
    await flushMicrotasks();
    expect(listHost.ref.data()).toEqual([{ id: '1', title: 'v2' }]);
    expect(detailHost.ref.data()).toEqual({ id: '1', title: 'v2' });
  });

  it('maintains bounded latency under continuous event streams (fixed window, not debounce)', async () => {
    const ch = controllableChannel<string>({
      onEvent: (_e, ctx) => ctx.invalidate(tasksTag()),
      coalesceMs: 50,
    });
    TestBed.configureTestingModule({ providers: [provideGyro({ channels: [ch.channel] })] });

    const list = queuedQuery<Task[]>([tasksTag()]);
    mountQuery(list.query);
    list.calls[0].resolve([{ id: '1', title: 'v1' }]);
    await flushMicrotasks();

    // Events every 20ms: window 1 starts at t=0 -> flushes at t=50; window 2 starts at t=60 -> flushes at t=110.
    ch.controls.emit('t0');
    await vi.advanceTimersByTimeAsync(20);
    ch.controls.emit('t20');
    await vi.advanceTimersByTimeAsync(20);
    ch.controls.emit('t40');
    expect(list.handler).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(10); // t=50
    expect(list.handler).toHaveBeenCalledTimes(2);
    list.calls[1].resolve([{ id: '1', title: 'v2' }]);
    await flushMicrotasks();

    await vi.advanceTimersByTimeAsync(10); // t=60
    ch.controls.emit('t60');
    await vi.advanceTimersByTimeAsync(20); // t=80
    ch.controls.emit('t80');
    await vi.advanceTimersByTimeAsync(20); // t=100
    ch.controls.emit('t100');
    expect(list.handler).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(10); // t=110
    expect(list.handler).toHaveBeenCalledTimes(3);
  });

  it('isolates coalesceMs windows per channel', async () => {
    const fast = controllableChannel<string>({
      onEvent: (_e, ctx) => ctx.invalidate(tasksTag()),
      coalesceMs: 30,
    });
    const slow = controllableChannel<string>({
      onEvent: (_e, ctx) => ctx.invalidate(summaryTag()),
      coalesceMs: 120,
    });
    TestBed.configureTestingModule({
      providers: [provideGyro({ channels: [fast.channel, slow.channel] })],
    });

    const list = queuedQuery<Task[]>([tasksTag()]);
    const summary = queuedQuery<number>([summaryTag()]);
    mountQuery(list.query);
    mountQuery(summary.query);
    list.calls[0].resolve([]);
    summary.calls[0].resolve(0);
    await flushMicrotasks();

    fast.controls.emit('a');
    slow.controls.emit('b');

    await vi.advanceTimersByTimeAsync(30);
    expect(list.handler).toHaveBeenCalledTimes(2);
    expect(summary.handler).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(89);
    expect(summary.handler).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);
    expect(summary.handler).toHaveBeenCalledTimes(2);
  });

  it.each([0, -1, -50, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])(
    'flushes synchronously with zero timers when coalesceMs is %s',
    async (immediateMs) => {
      const ch = controllableChannel<string>({
        onEvent: (_e, ctx) => ctx.invalidate(tasksTag()),
        coalesceMs: immediateMs,
      });
      TestBed.configureTestingModule({ providers: [provideGyro({ channels: [ch.channel] })] });

      const list = queuedQuery<Task[]>([tasksTag()]);
      mountQuery(list.query);
      list.calls[0].resolve([{ id: '1', title: 'v1' }]);
      await flushMicrotasks();

      ch.controls.emit('now');
      expect(list.handler).toHaveBeenCalledTimes(2);
      expect(vi.getTimerCount()).toBe(0);
    },
  );

  it('flows coalesced invalidations into Trailing Refetch when a matching entry is already fetching', async () => {
    const ch = controllableChannel<string>({
      onEvent: (_e, ctx) => ctx.invalidate(tasksTag()),
      coalesceMs: 50,
    });
    TestBed.configureTestingModule({ providers: [provideGyro({ channels: [ch.channel] })] });

    const list = queuedQuery<Task[]>([tasksTag()]);
    const { ref } = mountQuery(list.query);
    // Initial fetch is still in flight.
    expect(list.handler).toHaveBeenCalledTimes(1);
    expect(ref.isFetching()).toBe(true);

    // Burst arrives and flushes while fetch #1 is still in flight.
    ch.controls.emit('e1');
    ch.controls.emit('e2');
    await vi.advanceTimersByTimeAsync(50);
    // No parallel duplicate GET.
    expect(list.handler).toHaveBeenCalledTimes(1);

    // Settling fetch #1 immediately triggers one Trailing Refetch.
    list.calls[0].resolve([{ id: '1', title: 'stale' }]);
    await flushMicrotasks();
    expect(list.handler).toHaveBeenCalledTimes(2);
    expect(ref.isFetching()).toBe(true);

    list.calls[1].resolve([{ id: '1', title: 'fresh' }]);
    await flushMicrotasks();
    expect(ref.data()).toEqual([{ id: '1', title: 'fresh' }]);
    expect(ref.isFetching()).toBe(false);
  });

  it('schedules no timer when ctx.invalidate() is called with zero tags', async () => {
    const ch = controllableChannel<string>({
      onEvent: (_e, ctx) => ctx.invalidate(),
      coalesceMs: 50,
    });
    TestBed.configureTestingModule({ providers: [provideGyro({ channels: [ch.channel] })] });

    const list = queuedQuery<Task[]>([tasksTag()]);
    mountQuery(list.query);
    list.calls[0].resolve([]);
    await flushMicrotasks();

    ch.controls.emit('empty');
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(100);
    expect(list.handler).toHaveBeenCalledTimes(1);
  });
});

describe('Change Channel direct cache operations', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('writes with ctx.setQueryData at once (bypassing coalesceMs), supports zero-arg and parameterized overloads, skips schema, and stays on top of the result of a running fetch', async () => {
    const TaskSchema = type({ id: 'string', title: 'string' });
    const schemaCalls = vi.fn();
    const listQuery = defineQuery({
      handler: () => deferred<Task[]>().promise,
      tags: [tasksTag()],
    });
    const detailCalls: ReturnType<typeof deferred<Task>>[] = [];
    const detailSignals: AbortSignal[] = [];
    const detailQuery = defineQuery({
      handler: (_id: string, ctx) => {
        const call = deferred<Task>();
        detailCalls.push(call);
        detailSignals.push(ctx.signal);
        return call.promise;
      },
      tags: (id) => [taskByIdTag(id)],
      schema: {
        '~standard': {
          version: 1,
          vendor: 'test',
          validate: (value: unknown) => {
            schemaCalls();
            return TaskSchema['~standard'].validate(value);
          },
        },
      },
    });

    const ch = controllableChannel<{ task: Task }>({
      coalesceMs: 500,
      onEvent: ({ task }, ctx) => {
        expectTypeOf(ctx.setQueryData).toEqualTypeOf<GyroHandle['setQueryData']>();
        ctx.setQueryData(listQuery, [task]);
        ctx.setQueryData(detailQuery, task.id, task);
      },
    });

    TestBed.configureTestingModule({ providers: [provideGyro({ channels: [ch.channel] })] });

    const detailHost = mountWithArgs(detailQuery, '1');
    expect(detailCalls).toHaveLength(1);
    expect(detailHost.ref.isFetching()).toBe(true);

    // Push applies synchronously without waiting for 500ms coalesceMs, leaves the running detail GET alone, and skips schema.
    ch.controls.emit({ task: { id: '1', title: 'pushed' } });
    expect(vi.getTimerCount()).toBe(0);
    expect(detailSignals[0].aborted).toBe(false);
    expect(detailHost.ref.data()).toEqual({ id: '1', title: 'pushed' });
    expect(detailHost.ref.status()).toBe('success');
    expect(detailHost.ref.isFetching()).toBe(true);
    expect(schemaCalls).not.toHaveBeenCalled();

    // The pushed value stays on top of the GET that was running when it arrived.
    detailCalls[0].resolve({ id: '1', title: 'fetched' });
    await flushMicrotasks();
    expect(detailHost.ref.isFetching()).toBe(false);
    expect(detailHost.ref.data()).toEqual({ id: '1', title: 'pushed' });

    // Cold listQuery was seeded immediately and mounting it requires zero fetches.
    const listHost = mountQuery(listQuery);
    expect(listHost.ref.data()).toEqual([{ id: '1', title: 'pushed' }]);
    expect(listHost.ref.isFetching()).toBe(false);
  });

  it('updates every cached entry with ctx.update at once (bypassing coalesceMs), reading server data with ctx.getQueryData', async () => {
    const lists = queuedQueryByArgs<string, Task[]>();
    const detail = queuedQueryByArgs<string, Task>();
    const ch = controllableChannel<{ id: string; suffix: string }>({
      coalesceMs: 500,
      onEvent: ({ id, suffix }, ctx) => {
        expectTypeOf(ctx.update).toEqualTypeOf<GyroHandle['update']>();
        expectTypeOf(ctx.getQueryData).toEqualTypeOf<GyroHandle['getQueryData']>();
        const task = ctx.getQueryData(detail.query, id);
        if (!task) return;
        const pushed = { ...task, title: `${task.title} ${suffix}` };
        ctx.update(lists.query, (data) => data.map((item) => (item.id === id ? pushed : item)));
      },
    });
    TestBed.configureTestingModule({ providers: [provideGyro({ channels: [ch.channel] })] });
    const open = mountWithArgs(lists.query, 'open');
    const all = mountWithArgs(lists.query, 'all');
    mountWithArgs(detail.query, '1');
    lists.calls[0].resolve([{ id: '1', title: 'v1' }]);
    lists.calls[1].resolve([
      { id: '1', title: 'v1' },
      { id: '2', title: 'v1' },
    ]);
    detail.calls[0].resolve({ id: '1', title: 'v1' });
    await flushMicrotasks();

    ch.controls.emit({ id: '1', suffix: 'pushed' });
    ch.controls.emit({ id: 'not cached', suffix: 'pushed' });

    expect(open.ref.data()).toEqual([{ id: '1', title: 'v1 pushed' }]);
    expect(all.ref.data()).toEqual([
      { id: '1', title: 'v1 pushed' },
      { id: '2', title: 'v1' },
    ]);
    expect(vi.getTimerCount()).toBe(0);
    expect(lists.handler).toHaveBeenCalledTimes(2);
    expect(detail.handler).toHaveBeenCalledTimes(1);
  });

  it('updates every entry carrying a Typed Tag with ctx.update, and invalidates Typed Tags', async () => {
    const byIdTag = defineTag<Task, [id: string]>((id) => `typed-task:${id}`);
    const detail = queuedQueryByArgs<string, Task>((id) => [byIdTag(id)]);
    const preview = queuedQuery<Task>([byIdTag('1')]);
    const joined = queuedQuery<{ task: Task }>([invalidationOnly(byIdTag('1'))]);
    const ch = controllableChannel<Task>({
      coalesceMs: 50,
      onEvent: (task, ctx) => {
        ctx.update(byIdTag(task.id), () => task);
        ctx.invalidate(byIdTag(task.id));
      },
    });
    TestBed.configureTestingModule({ providers: [provideGyro({ channels: [ch.channel] })] });
    const detailHost = mountWithArgs(detail.query, '1');
    const previewHost = mountQuery(preview.query);
    const joinedHost = mountQuery(joined.query);
    const original: Task = { id: '1', title: 'v1' };
    detail.calls[0].resolve(original);
    preview.calls[0].resolve(original);
    joined.calls[0].resolve({ task: original });
    await flushMicrotasks();

    const pushed: Task = { id: '1', title: 'pushed' };
    ch.controls.emit(pushed);

    expect(detailHost.ref.data()).toBe(pushed);
    expect(previewHost.ref.data()).toBe(pushed);
    expect(joinedHost.ref.data()).toEqual({ task: original });
    expect(joined.handler).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(50);
    for (const { handler } of [detail, preview, joined]) expect(handler).toHaveBeenCalledTimes(2);
  });

  it('ignores ctx.update once the channel is disconnected', async () => {
    let kept: ChannelEventContext | undefined;
    const ch = controllableChannel<string>({
      onEvent: (_event, ctx) => {
        kept = ctx;
      },
    });
    TestBed.configureTestingModule({ providers: [provideGyro({ channels: [ch.channel] })] });
    const list = queuedQuery<Task[]>();
    mountQuery(list.query);
    ch.controls.emit('keep the context');
    const gyro = TestBed.runInInjectionContext(() => injectGyro());
    gyro.reset();
    gyro.setQueryData(list.query, [{ id: '1', title: 'v1' }]);
    const clear = vi.fn(() => []);

    kept?.update(list.query, clear);

    expect(kept).toBeDefined();
    expect(clear).not.toHaveBeenCalled();
    expect(gyro.getQueryData(list.query)).toEqual([{ id: '1', title: 'v1' }]);
  });
});

describe('Change Channel reconnect() catch-up', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('invalidates only configured reconnectTags through the coalesced Trailing Refetch path', async () => {
    const ch = controllableChannel<string>({
      onEvent: () => undefined,
      coalesceMs: 50,
      reconnectTags: [tasksTag()],
    });
    TestBed.configureTestingModule({ providers: [provideGyro({ channels: [ch.channel] })] });

    const list = queuedQuery<Task[]>([tasksTag()]);
    const summary = queuedQuery<number>([summaryTag()]);
    const listHost = mountQuery(list.query);
    const summaryHost = mountQuery(summary.query);

    list.calls[0].resolve([{ id: '1', title: 'v1' }]);
    summary.calls[0].resolve(1);
    await flushMicrotasks();

    // Rapid reconnect flaps coalesce into one flush.
    ch.controls.reconnect();
    ch.controls.reconnect();
    await vi.advanceTimersByTimeAsync(49);
    expect(list.handler).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);
    expect(list.handler).toHaveBeenCalledTimes(2);
    expect(summary.handler).toHaveBeenCalledTimes(1);
    expect(summaryHost.ref.isFetching()).toBe(false);

    // Reconnect arriving mid-fetch queues Trailing Refetch.
    ch.controls.reconnect();
    await vi.advanceTimersByTimeAsync(50);
    expect(list.handler).toHaveBeenCalledTimes(2);

    list.calls[1].resolve([{ id: '1', title: 'v2' }]);
    await flushMicrotasks();
    expect(list.handler).toHaveBeenCalledTimes(3);

    list.calls[2].resolve([{ id: '1', title: 'v3' }]);
    await flushMicrotasks();
    expect(listHost.ref.data()).toEqual([{ id: '1', title: 'v3' }]);
  });

  it('accepts Typed Tags as reconnectTags, refetching a join that carries one as invalidation only', async () => {
    const allTag = defineTag<Task[]>('typed-tasks');
    const ch = controllableChannel<string>({
      onEvent: () => undefined,
      coalesceMs: 0,
      reconnectTags: [allTag()],
    });
    TestBed.configureTestingModule({ providers: [provideGyro({ channels: [ch.channel] })] });
    const list = queuedQuery<Task[]>([allTag()]);
    const joined = queuedQuery<{ tasks: Task[] }>([invalidationOnly(allTag())]);
    mountQuery(list.query);
    mountQuery(joined.query);
    list.calls[0].resolve([]);
    joined.calls[0].resolve({ tasks: [] });
    await flushMicrotasks();

    ch.controls.reconnect();

    expect(list.handler).toHaveBeenCalledTimes(2);
    expect(joined.handler).toHaveBeenCalledTimes(2);
  });

  it('invalidates all cached entries when reconnectTags is omitted: refetches active subscribers and marks unsubscribed warm entries stale with zero background fetches', async () => {
    const ch = controllableChannel<string>({
      onEvent: () => undefined,
      coalesceMs: 50,
    });
    TestBed.configureTestingModule({ providers: [provideGyro({ channels: [ch.channel] })] });

    const tagged = queuedQuery<Task[]>([tasksTag()]);
    const untagged = queuedQuery<string>([]);
    const idleQuery = queuedQuery<number>([summaryTag()]);

    const taggedHost = mountQuery(tagged.query);
    const untaggedHost = mountQuery(untagged.query);
    const idleHost = mountQuery(idleQuery.query);

    tagged.calls[0].resolve([{ id: '1', title: 'v1' }]);
    untagged.calls[0].resolve('u1');
    idleQuery.calls[0].resolve(10);
    await flushMicrotasks();

    // Unsubscribe idleQuery so it stays warm in cache with zero subscribers.
    idleHost.fixture.destroy();

    ch.controls.reconnect();
    ch.controls.reconnect();
    await vi.advanceTimersByTimeAsync(50);

    // Active subscribers (tagged & untagged) refetch once; unsubscribed warm entry does NOT fetch in background.
    expect(tagged.handler).toHaveBeenCalledTimes(2);
    expect(untagged.handler).toHaveBeenCalledTimes(2);
    expect(idleQuery.handler).toHaveBeenCalledTimes(1);

    tagged.calls[1].resolve([{ id: '1', title: 'v2' }]);
    untagged.calls[1].resolve('u2');
    await flushMicrotasks();
    expect(taggedHost.ref.data()).toEqual([{ id: '1', title: 'v2' }]);
    expect(untaggedHost.ref.data()).toBe('u2');

    // Remounting the warm entry refetches it (marked stale) while keeping prior data visible.
    const idleRemount = mountQuery(idleQuery.query);
    expect(idleRemount.ref.data()).toBe(10);
    expect(idleRemount.ref.isFetching()).toBe(true);
    expect(idleRemount.ref.isLoading()).toBe(false);
    expect(idleQuery.handler).toHaveBeenCalledTimes(2);
    idleQuery.calls[1].resolve(20);
    await flushMicrotasks();
    expect(idleRemount.ref.data()).toBe(20);
  });

  it('invalidates nothing when reconnectTags is explicitly empty', async () => {
    const ch = controllableChannel<string>({
      onEvent: () => undefined,
      coalesceMs: 0,
      reconnectTags: [],
    });
    TestBed.configureTestingModule({ providers: [provideGyro({ channels: [ch.channel] })] });

    const list = queuedQuery<Task[]>([tasksTag()]);
    mountQuery(list.query);
    list.calls[0].resolve([]);
    await flushMicrotasks();

    ch.controls.reconnect();
    expect(list.handler).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('flushes reconnect() synchronously when coalesceMs is 0', async () => {
    const ch = controllableChannel<string>({
      onEvent: () => undefined,
      coalesceMs: 0,
    });
    TestBed.configureTestingModule({ providers: [provideGyro({ channels: [ch.channel] })] });

    const list = queuedQuery<Task[]>([tasksTag()]);
    mountQuery(list.query);
    list.calls[0].resolve([]);
    await flushMicrotasks();

    ch.controls.reconnect();
    expect(list.handler).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('ɵGYRO_CHANNEL_INTERCEPTOR delegation', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('registers configured channels on root init, delegates connect/cleanup instead of real connect, preserves Setup Factory and onEvent, and reconnects after reset()', async () => {
    const registered: (readonly ChannelDefinition<never>[])[] = [];
    const intercepted = new Map<
      ChannelDefinition<never>,
      { controls: ChannelControls<unknown>; cleanup: ReturnType<typeof vi.fn<() => void>> }
    >();
    const interceptor: ɵGyroChannelInterceptor = {
      register: vi.fn((channels) => {
        registered.push(channels);
      }),
      connect: vi.fn((def, controls) => {
        const cleanup = vi.fn();
        intercepted.set(def, { controls, cleanup });
        return cleanup;
      }),
    };

    const setupSpy = vi.fn();
    const realConnect = vi.fn((_controls: ChannelControls<{ id: string }>) => vi.fn());
    const channel = defineChannel(() => {
      setupSpy();
      return {
        connect: realConnect,
        onEvent: (event, ctx) => {
          ctx.invalidate(taskByIdTag(event.id));
        },
        coalesceMs: 50,
      };
    });

    TestBed.configureTestingModule({
      providers: [
        provideGyro({ channels: [channel] }),
        { provide: ɵGYRO_CHANNEL_INTERCEPTOR, useValue: interceptor },
      ],
    });

    // Injecting the interceptor before any query mounts already sees the registered channels.
    TestBed.inject(ɵGYRO_CHANNEL_INTERCEPTOR);
    expect(registered).toEqual([[channel]]);
    expect(setupSpy).not.toHaveBeenCalled();
    expect(interceptor.connect).not.toHaveBeenCalled();
    expect(realConnect).not.toHaveBeenCalled();

    // First active subscriber runs Setup Factory and delegates connect to the interceptor.
    const detail = queuedQuery<Task>([taskByIdTag('1')]);
    const host1 = mountQuery(detail.query);
    detail.calls[0].resolve({ id: '1', title: 'v1' });
    await flushMicrotasks();

    expect(setupSpy).toHaveBeenCalledTimes(1);
    expect(realConnect).not.toHaveBeenCalled();
    expect(interceptor.connect).toHaveBeenCalledTimes(1);

    // Emitting through intercepted controls runs the real onEvent and coalescing.
    const firstSession = intercepted.get(channel);
    expect(firstSession).toBeDefined();
    firstSession?.controls.emit({ id: '1' });
    await vi.advanceTimersByTimeAsync(50);
    expect(detail.handler).toHaveBeenCalledTimes(2);
    detail.calls[1].resolve({ id: '1', title: 'v2' });
    await flushMicrotasks();
    expect(host1.ref.data()).toEqual({ id: '1', title: 'v2' });

    // reset() invokes the interceptor's cleanup callback and cancels pending timers.
    firstSession?.controls.emit({ id: '1' });
    TestBed.runInInjectionContext(() => injectGyro().reset());
    expect(firstSession?.cleanup).toHaveBeenCalledTimes(1);
    await flushMicrotasks();
    expect(vi.getTimerCount()).toBe(0);

    // Next subscriber reconnects via the interceptor without re-running Setup Factory.
    host1.fixture.destroy();
    const host2 = mountQuery(detail.query);
    expect(setupSpy).toHaveBeenCalledTimes(1);
    expect(realConnect).not.toHaveBeenCalled();
    expect(interceptor.connect).toHaveBeenCalledTimes(2);
    detail.calls[2].resolve({ id: '1', title: 'v3' });
    await flushMicrotasks();
    expect(host2.ref.data()).toEqual({ id: '1', title: 'v3' });

    // Reconnect through intercepted controls triggers real coalesced catch-up.
    const secondSession = intercepted.get(channel);
    secondSession?.controls.reconnect();
    await vi.advanceTimersByTimeAsync(50);
    expect(detail.handler).toHaveBeenCalledTimes(4);

    // Destroying root injector invokes the interceptor's cleanup.
    TestBed.resetTestingModule();
    expect(secondSession?.cleanup).toHaveBeenCalledTimes(1);
  });

  it('registers channels with ɵGYRO_CHANNEL_INTERCEPTOR on SSR without calling connect', () => {
    const registered: (readonly ChannelDefinition<never>[])[] = [];
    const interceptor: ɵGyroChannelInterceptor = {
      register: vi.fn((channels) => registered.push(channels)),
      connect: vi.fn(() => vi.fn()),
    };
    const ch = controllableChannel<string>({ onEvent: () => undefined });
    const list = queuedQuery<Task[]>([tasksTag()]);

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'server' },
        provideGyro({ channels: [ch.channel] }),
        { provide: ɵGYRO_CHANNEL_INTERCEPTOR, useValue: interceptor },
      ],
    });

    TestBed.inject(ɵGYRO_CHANNEL_INTERCEPTOR);
    expect(registered).toEqual([[ch.channel]]);

    mountQuery(list.query);
    expect(interceptor.connect).not.toHaveBeenCalled();
    expect(ch.connect).not.toHaveBeenCalled();
  });
});
