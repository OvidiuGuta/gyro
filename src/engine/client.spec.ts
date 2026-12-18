import { afterAll, afterEach, beforeAll, describe, expect, expectTypeOf, it, vi } from 'vitest';
import { setupWorker } from 'msw/browser';
import { api } from '../domain/api';
import type { Task, TaskListResponse, TaskSummary } from '../domain/task';
import { createTaskHandlers } from '../mock/handlers';
import { createTaskStore } from '../mock/task-store';
import { defineQuery } from './define';
import { createSpikeClient, formatTimeline } from './client';

function waitFor(predicate: () => boolean, timeoutMs = 2000): Promise<void> {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const check = () => {
      if (predicate()) {
        resolve();
        return;
      }
      if (Date.now() - start > timeoutMs) {
        reject(new Error('Timed out waiting for condition'));
        return;
      }
      setTimeout(check, 5);
    };
    check();
  });
}

describe('SpikeClient — deduped queries, cleanup, and timeline', () => {
  const store = createTaskStore();
  const requests: Array<{ method: string; url: string }> = [];

  const worker = setupWorker(
    ...createTaskHandlers(store, {
      delayMs: 25,
      onRequest: (entry) => {
        requests.push(entry);
      },
    }),
  );

  beforeAll(async () => {
    await worker.start({ quiet: true });
  });

  afterEach(() => {
    store.reset();
    requests.length = 0;
  });

  afterAll(() => {
    worker.stop();
  });

  it('deduplicates two concurrent subscribers to the same query and synchronizes their reactive signals', async () => {
    const client = createSpikeClient();

    const readerA = client.query(api.tasks.list, { status: 'open' });
    const readerB = client.query(api.tasks.list, { status: 'open' });

    expectTypeOf(readerA.data()).toEqualTypeOf<TaskListResponse | undefined>();
    expect(readerA.status()).toBe('loading');
    expect(readerA.isLoading()).toBe(true);
    expect(readerB.status()).toBe('loading');
    expect(readerB.isLoading()).toBe(true);

    const seenByA: Array<TaskListResponse | undefined> = [];
    const seenByB: Array<TaskListResponse | undefined> = [];
    readerA.data.subscribe((value) => seenByA.push(value));
    readerB.data.subscribe((value) => seenByB.push(value));

    await waitFor(() => readerA.status() === 'success' && readerB.status() === 'success');

    expect(requests).toHaveLength(1);
    expect(requests[0]?.url).toContain('/api/tasks?status=open');

    expect(readerA.isLoading()).toBe(false);
    expect(readerB.isLoading()).toBe(false);
    expect(readerA.error()).toBeUndefined();
    expect(readerB.error()).toBeUndefined();
    expect(readerA.data()?.items.length).toBeGreaterThan(0);
    expect(readerB.data()).toEqual(readerA.data());
    expect(seenByA).toHaveLength(1);
    expect(seenByB).toHaveLength(1);

    // Third subscriber joins after resolution -> cache hit, still 1 total request
    const readerC = client.query(api.tasks.list, { status: 'open' });
    expect(readerC.status()).toBe('success');
    expect(readerC.isLoading()).toBe(false);
    expect(readerC.data()).toEqual(readerA.data());
    expect(requests).toHaveLength(1);

    // Timeline records subscribe, fetch:start, dedup:join, fetch:success, cache:hit
    const types = client.getTimeline().map((event) => event.type);
    expect(types).toEqual([
      'subscribe',
      'fetch:start',
      'subscribe',
      'dedup:join',
      'fetch:success',
      'subscribe',
      'cache:hit',
    ]);
    expect(formatTimeline(client.getTimeline())).toContain('dedup:join');

    readerA.unsubscribe();
    readerB.unsubscribe();
    readerC.unsubscribe();
  });

  it('infers zero-arg and parameterized queries cleanly at call sites', async () => {
    const client = createSpikeClient();

    const summaryReader = client.query(api.tasks.summary);
    const detailReader = client.query(api.tasks.byId, { id: 'task-1' });

    expectTypeOf(summaryReader.data()).toEqualTypeOf<TaskSummary | undefined>();
    expectTypeOf(detailReader.data()).toEqualTypeOf<Task | undefined>();

    await waitFor(
      () => summaryReader.status() === 'success' && detailReader.status() === 'success',
    );

    expect(summaryReader.data()?.total).toBe(6);
    expect(detailReader.data()?.id).toBe('task-1');

    summaryReader.unsubscribe();
    detailReader.unsubscribe();
  });

  it('drops active subscriber tracking and aborts dangling in-flight work when all readers unsubscribe', async () => {
    const client = createSpikeClient();
    const aborted = vi.fn();
    let resolveFetch: ((value: string) => void) | undefined;

    const slowQuery = defineQuery({
      key: 'test.slow',
      fetch: (_args: { id: string }, ctx) =>
        new Promise<string>((resolve) => {
          ctx.signal.addEventListener('abort', () => aborted());
          resolveFetch = resolve;
        }),
    });

    const readerA = client.query(slowQuery, { id: '1' });
    const readerB = client.query(slowQuery, { id: '1' });

    const listenerA = vi.fn();
    readerA.data.subscribe(listenerA);

    // Unsubscribing one reader keeps the fetch alive
    readerA.unsubscribe();
    expect(aborted).not.toHaveBeenCalled();

    // Unsubscribing the last reader aborts dangling in-flight work and marks entry inactive
    readerB.unsubscribe();
    expect(aborted).toHaveBeenCalledTimes(1);

    // Late resolution after abort does not notify unsubscribed readers
    resolveFetch?.('late-value');
    await Promise.resolve();
    expect(listenerA).not.toHaveBeenCalled();

    // Calling unsubscribe again is a safe no-op
    readerB.unsubscribe();

    const types = client.getTimeline().map((event) => event.type);
    expect(types).toEqual([
      'subscribe',
      'fetch:start',
      'subscribe',
      'dedup:join',
      'unsubscribe',
      'unsubscribe',
      'entry:inactive',
    ]);
  });

  it('propagates fetch errors to shared subscribers and records fetch:error in the timeline', async () => {
    const client = createSpikeClient();

    const missingA = client.query(api.tasks.byId, { id: 'does-not-exist' });
    const missingB = client.query(api.tasks.byId, { id: 'does-not-exist' });

    await waitFor(() => missingA.status() === 'error' && missingB.status() === 'error');

    expect(requests).toHaveLength(1);
    expect(missingA.isLoading()).toBe(false);
    expect(missingB.isLoading()).toBe(false);
    expect(missingA.error()).toBeInstanceOf(Error);
    expect(missingB.error()).toBe(missingA.error());

    const types = client.getTimeline().map((event) => event.type);
    expect(types).toContain('fetch:error');

    missingA.unsubscribe();
    missingB.unsubscribe();
  });
});
