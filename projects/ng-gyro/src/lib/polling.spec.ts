import { Component, PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { type } from 'arktype';
import { provideGyro } from './config';
import { injectGyro } from './inject-gyro';
import { injectMutation } from './inject-mutation';
import { injectQuery } from './inject-query';
import { defineMutation } from './mutation';
import { defineQuery } from './query';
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
