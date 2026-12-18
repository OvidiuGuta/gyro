import { afterAll, afterEach, beforeAll, describe, expect, expectTypeOf, it, vi } from 'vitest';
import { setupWorker } from 'msw/browser';
import { api, taskTags } from '../domain/api';
import type { Task, TaskListResponse, TaskSummary } from '../domain/task';
import { createTaskHandlers } from '../mock/handlers';
import { createTaskStore } from '../mock/task-store';
import { defineMutation, defineQuery } from './define';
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

  it('mutates a task in MSW and invalidates matching subscribed queries in one coordinated refetch pass', async () => {
    const client = createSpikeClient();

    const detail = client.query(api.tasks.byId, { id: 'task-1' });
    const openList = client.query(api.tasks.list, { status: 'open' });
    const summary = client.query(api.tasks.summary);

    await waitFor(
      () =>
        detail.status() === 'success' &&
        openList.status() === 'success' &&
        summary.status() === 'success',
    );

    expect(summary.data()).toEqual({ total: 6, open: 4, done: 2 });

    requests.length = 0;
    client.clearTimeline();

    const updated = await client.mutate(api.tasks.update, {
      id: 'task-1',
      title: 'Updated contract',
      status: 'done',
    });

    expectTypeOf(updated).toEqualTypeOf<Task>();
    expect(updated.title).toBe('Updated contract');
    expect(updated.status).toBe('done');
    expect(updated.version).toBe(2);
    expect(store.getById('task-1')?.title).toBe('Updated contract');

    await waitFor(
      () =>
        detail.data()?.title === 'Updated contract' &&
        openList.data()?.items.every((item) => item.id !== 'task-1') === true &&
        summary.data()?.done === 3,
    );

    expect(detail.data()?.status).toBe('done');
    expect(summary.data()).toEqual({ total: 6, open: 3, done: 3 });

    // 1 PATCH + 3 GET refetches (openList matches both tasks and tasks:status:open, refetched only once)
    const patchRequests = requests.filter((req) => req.method === 'PATCH');
    const getRequests = requests.filter((req) => req.method === 'GET');
    expect(patchRequests).toHaveLength(1);
    expect(getRequests).toHaveLength(3);

    detail.unsubscribe();
    openList.unsubscribe();
    summary.unsubscribe();
  });

  it('marks unsubscribed cached queries stale on invalidation without triggering background fetches', async () => {
    const client = createSpikeClient();

    const detail = client.query(api.tasks.byId, { id: 'task-1' });
    await waitFor(() => detail.status() === 'success');
    expect(detail.data()?.title).toBe('Design tag invalidation contract');

    detail.unsubscribe();
    requests.length = 0;
    client.clearTimeline();

    await client.mutate(api.tasks.update, {
      id: 'task-1',
      title: 'Edited while unsubscribed',
    });

    // Only PATCH ran; no background GET for unsubscribed cached detail query
    expect(requests.filter((req) => req.method === 'PATCH')).toHaveLength(1);
    expect(requests.filter((req) => req.method === 'GET')).toHaveLength(0);

    const staleEvents = client.getTimeline().filter((event) => event.type === 'cache:stale');
    expect(staleEvents).toHaveLength(1);
    expect(staleEvents[0]?.cacheKey).toContain('tasks.byId');

    // Re-subscribing later triggers a fresh fetch instead of a stale cache hit
    const resubscribed = client.query(api.tasks.byId, { id: 'task-1' });
    await waitFor(() => resubscribed.status() === 'success');
    expect(resubscribed.data()?.title).toBe('Edited while unsubscribed');
    expect(requests.filter((req) => req.method === 'GET')).toHaveLength(1);

    // Direct client.invalidate on a subscribed tag triggers a refetch
    store.update('task-1', { title: 'Updated out of band' });
    await client.invalidate(taskTags.byId('task-1'));
    expect(resubscribed.data()?.title).toBe('Updated out of band');
    expect(requests.filter((req) => req.method === 'GET')).toHaveLength(2);

    resubscribed.unsubscribe();
  });

  it('demonstrates coarse tag over-invalidation versus fine-grained filtered tags when editing an open task title', async () => {
    const client = createSpikeClient();

    // 1. Coarse list tags: both open and done lists include taskTags.all()
    const coarseOpen = client.query(api.tasks.list, { status: 'open' });
    const coarseDone = client.query(api.tasks.list, { status: 'done' });
    await waitFor(() => coarseOpen.status() === 'success' && coarseDone.status() === 'success');

    requests.length = 0;
    await client.mutate(api.tasks.update, { id: 'task-1', title: 'Coarse title edit' });

    const coarseOpenFetches = requests.filter(
      (req) => req.method === 'GET' && req.url.includes('status=open'),
    );
    const coarseDoneFetches = requests.filter(
      (req) => req.method === 'GET' && req.url.includes('status=done'),
    );
    expect(coarseOpenFetches).toHaveLength(1);
    expect(coarseDoneFetches).toHaveLength(1);

    coarseOpen.unsubscribe();
    coarseDone.unsubscribe();

    // 2. Fine-grained filtered tags: status-filtered lists only carry taskTags.byStatus(status)
    const fineOpen = client.query(api.tasks.listFiltered, { status: 'open' });
    const fineDone = client.query(api.tasks.listFiltered, { status: 'done' });
    await waitFor(() => fineOpen.status() === 'success' && fineDone.status() === 'success');

    requests.length = 0;
    await client.mutate(api.tasks.update, { id: 'task-1', title: 'Fine-grained title edit' });

    const fineOpenFetches = requests.filter(
      (req) => req.method === 'GET' && req.url.includes('status=open'),
    );
    const fineDoneFetches = requests.filter(
      (req) => req.method === 'GET' && req.url.includes('status=done'),
    );
    expect(fineOpenFetches).toHaveLength(1);
    expect(fineDoneFetches).toHaveLength(0);
    expect(fineOpen.data()?.items.find((task) => task.id === 'task-1')?.title).toBe(
      'Fine-grained title edit',
    );

    fineOpen.unsubscribe();
    fineDone.unsubscribe();
  });

  it('polls periodically while subscribed, coalesces with in-flight fetches, and stops polling on final unsubscribe', async () => {
    vi.useFakeTimers();
    try {
      const client = createSpikeClient();
      const pendingResolvers: Array<(value: string) => void> = [];
      const fetchSpy = vi.fn(
        () =>
          new Promise<string>((resolve) => {
            pendingResolvers.push(resolve);
          }),
      );

      const polledQuery = defineQuery({
        key: 'test.polled',
        tags: [taskTags.summary()],
        pollIntervalMs: 100,
        fetch: fetchSpy,
      });

      const subA = client.query(polledQuery);
      const subB = client.query(polledQuery);
      expect(fetchSpy).toHaveBeenCalledTimes(1);

      // Tick while initial fetch is still in flight -> coalesces, no duplicate fetch
      await vi.advanceTimersByTimeAsync(100);
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(client.getTimeline().some((event) => event.type === 'poll:coalesce')).toBe(true);

      // Complete initial fetch
      pendingResolvers.shift()?.('v1');
      await Promise.resolve();
      await Promise.resolve();
      expect(subA.data()).toBe('v1');
      expect(subB.data()).toBe('v1');

      // Next interval triggers a fresh polled fetch
      await vi.advanceTimersByTimeAsync(100);
      expect(fetchSpy).toHaveBeenCalledTimes(2);
      pendingResolvers.shift()?.('v2');
      await Promise.resolve();
      await Promise.resolve();
      expect(subA.data()).toBe('v2');

      // Unsubscribing one reader keeps polling active for the remaining reader
      subA.unsubscribe();
      await vi.advanceTimersByTimeAsync(100);
      expect(fetchSpy).toHaveBeenCalledTimes(3);
      pendingResolvers.shift()?.('v3');
      await Promise.resolve();
      await Promise.resolve();
      expect(subB.data()).toBe('v3');

      // Unsubscribing the last reader stops scheduling ticks
      subB.unsubscribe();
      const tickCountAtStop = client
        .getTimeline()
        .filter((event) => event.type === 'poll:tick').length;
      await vi.advanceTimersByTimeAsync(500);
      expect(fetchSpy).toHaveBeenCalledTimes(3);
      expect(client.getTimeline().filter((event) => event.type === 'poll:tick')).toHaveLength(
        tickCountAtStop,
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it('captures mutation triggers, invalidated tags, polling ticks and resulting refetches in the structured timeline', async () => {
    vi.useFakeTimers();
    try {
      const client = createSpikeClient();
      let counter = 0;

      const polledCounter = defineQuery({
        key: 'counter.value',
        tags: [taskTags.summary()],
        pollIntervalMs: 50,
        fetch: async () => ++counter,
      });

      const bumpCounter = defineMutation({
        key: 'counter.bump',
        invalidates: [taskTags.summary()],
        mutate: async () => {
          counter += 10;
          return counter;
        },
      });

      const failingMutation = defineMutation({
        key: 'counter.fail',
        invalidates: [taskTags.summary()],
        mutate: async () => {
          throw new Error('boom');
        },
      });

      const reader = client.query(polledCounter);
      await Promise.resolve();
      await Promise.resolve();
      expect(reader.data()).toBe(1);

      client.clearTimeline();

      // Mutation trigger + invalidation + resulting refetch
      await client.mutate(bumpCounter);
      expect(reader.data()).toBe(12);

      // Polling tick + resulting refetch
      await vi.advanceTimersByTimeAsync(50);
      await Promise.resolve();
      expect(reader.data()).toBe(13);

      // Failed mutation records mutation:error and does not invalidate
      await expect(client.mutate(failingMutation)).rejects.toThrow('boom');

      const events = client.getTimeline();
      const types = events.map((event) => event.type);

      expect(types).toContain('mutation:start');
      expect(types).toContain('mutation:success');
      expect(types).toContain('invalidate');
      expect(types).toContain('poll:tick');
      expect(types).toContain('fetch:start');
      expect(types).toContain('fetch:success');
      expect(types).toContain('mutation:error');

      const invalidateEvent = events.find((event) => event.type === 'invalidate');
      expect(invalidateEvent?.detail).toContain(taskTags.summary());

      const formatted = formatTimeline(events);
      expect(formatted).toContain('[mutation:start]');
      expect(formatted).toContain('[invalidate]');
      expect(formatted).toContain('[poll:tick]');

      reader.unsubscribe();
    } finally {
      vi.useRealTimers();
    }
  });

  it('exposes a read-only inspect() snapshot of active subscriptions, cached entries, and tag-to-query mappings', async () => {
    const client = createSpikeClient();

    const listHandle = client.query(api.tasks.listFiltered, { status: 'open' });
    const summaryHandle = client.query(api.tasks.summary);
    const feedHandle = client.paginatedQuery(api.tasks.feed, { limit: 2 });

    await waitFor(
      () =>
        listHandle.status() === 'success' &&
        summaryHandle.status() === 'success' &&
        feedHandle.status() === 'success',
    );

    const snapshot = client.inspect();
    expect(snapshot.entries).toHaveLength(3);

    const openEntry = snapshot.entries.find((e) => e.queryKey === 'tasks.listFiltered');
    expect(openEntry).toMatchObject({
      kind: 'query',
      queryKey: 'tasks.listFiltered',
      subscriberCount: 1,
      status: 'success',
      stale: false,
      inFlight: false,
      polling: false,
      optimisticLayerCount: 0,
    });
    expect(openEntry?.tags).toContain(taskTags.byStatus('open'));

    const feedEntry = snapshot.entries.find((e) => e.queryKey === 'tasks.feed');
    expect(feedEntry).toMatchObject({
      kind: 'paginated',
      queryKey: 'tasks.feed',
      subscriberCount: 1,
      status: 'success',
      pageCount: 1,
      itemCount: 2,
    });

    expect(snapshot.tagIndex[taskTags.byStatus('open')]).toContain(openEntry?.cacheKey);
    expect(snapshot.tagIndex[taskTags.summary()]).toContain('tasks.summary');
    expect(snapshot.tagIndex[taskTags.all()]).toContain(feedEntry?.cacheKey);

    // Unsubscribing drops subscriberCount to 0 and invalidation marks it stale
    summaryHandle.unsubscribe();
    await client.invalidate(taskTags.summary());

    const afterUnsub = client.inspect();
    const summaryAfter = afterUnsub.entries.find((e) => e.queryKey === 'tasks.summary');
    expect(summaryAfter?.subscriberCount).toBe(0);
    expect(summaryAfter?.stale).toBe(true);

    listHandle.unsubscribe();
    feedHandle.unsubscribe();
  });
});
