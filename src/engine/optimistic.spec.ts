import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { setupWorker } from 'msw/browser';
import { api, taskTags } from '../domain/api';
import type { Task } from '../domain/task';
import { createTaskHandlers } from '../mock/handlers';
import { createRealtimeMockHub } from '../mock/realtime';
import { createTaskStore } from '../mock/task-store';
import { createSpikeClient, formatTimeline } from './client';
import { defineMutation, defineQuery } from './define';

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

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('SpikeClient — optimistic updates and race-safe rollback', () => {
  const store = createTaskStore();
  const realtime = createRealtimeMockHub();
  const requests: Array<{ method: string; url: string }> = [];
  let responseDelayMs = 20;
  let failPatches = false;

  const worker = setupWorker(
    ...createTaskHandlers(store, {
      delayMs: () => responseDelayMs,
      shouldFail: (entry) =>
        failPatches && entry.method === 'PATCH'
          ? { status: 409, message: 'Conflict: server rejected update' }
          : false,
      onRequest: (entry) => {
        requests.push(entry);
      },
    }),
    ...realtime.handlers,
  );

  beforeAll(async () => {
    await worker.start({ quiet: true });
  });

  afterEach(() => {
    realtime.reset();
    store.reset();
    requests.length = 0;
    responseDelayMs = 20;
    failPatches = false;
  });

  afterAll(() => {
    worker.stop();
  });

  it('updates subscribed query signals immediately before the REST mutation response returns', async () => {
    const client = createSpikeClient();
    const detail = client.query(api.tasks.byId, { id: 'task-1' });
    const openList = client.query(api.tasks.listFiltered, { status: 'open' });

    await waitFor(() => detail.status() === 'success' && openList.status() === 'success');
    const originalTitle = detail.data()!.title;

    responseDelayMs = 120;
    client.clearTimeline();

    const mutationPromise = client.mutate(api.tasks.updateOptimistic, {
      id: 'task-1',
      title: 'Optimistic title immediately visible',
    });

    // Immediately updated before REST PATCH resolves
    expect(detail.data()?.title).toBe('Optimistic title immediately visible');
    expect(openList.data()?.items.find((t) => t.id === 'task-1')?.title).toBe(
      'Optimistic title immediately visible',
    );
    expect(store.getById('task-1')?.title).toBe(originalTitle);

    await mutationPromise;

    detail.unsubscribe();
    openList.unsubscribe();
  });

  it('reconciles the cache cleanly with authoritative server data after a successful optimistic mutation', async () => {
    const client = createSpikeClient();
    const detail = client.query(api.tasks.byId, { id: 'task-1' });
    await waitFor(() => detail.status() === 'success');
    expect(detail.data()?.version).toBe(1);

    responseDelayMs = 40;
    client.clearTimeline();

    const mutationPromise = client.mutate(api.tasks.updateOptimistic, {
      id: 'task-1',
      title: 'Committed title',
    });

    // Optimistic version is still 1 before server responds
    expect(detail.data()?.title).toBe('Committed title');
    expect(detail.data()?.version).toBe(1);

    const updated = await mutationPromise;
    expect(updated.version).toBe(2);

    // After invalidation refetch settles, authoritative server version (2) is in cache
    expect(detail.data()?.title).toBe('Committed title');
    expect(detail.data()?.version).toBe(2);

    const types = client.getTimeline().map((e) => e.type);
    expect(types.indexOf('optimistic:apply')).toBeLessThan(types.indexOf('mutation:success'));
    expect(types.indexOf('mutation:success')).toBeLessThan(types.indexOf('optimistic:reconcile'));

    detail.unsubscribe();
  });

  it('rolls back cleanly to pre-mutation state and surfaces the mutation error when the REST mutation fails with no overlapping events', async () => {
    const client = createSpikeClient();
    const detail = client.query(api.tasks.byId, { id: 'task-1' });
    const openList = client.query(api.tasks.listFiltered, { status: 'open' });

    await waitFor(() => detail.status() === 'success' && openList.status() === 'success');
    const preMutationTask = detail.data()!;

    failPatches = true;
    responseDelayMs = 40;
    client.clearTimeline();

    const mutationPromise = client.mutate(api.tasks.updateOptimistic, {
      id: 'task-1',
      title: 'Will be rejected',
    });

    // Optimistic state is applied while pending
    expect(detail.data()?.title).toBe('Will be rejected');
    expect(openList.data()?.items.find((t) => t.id === 'task-1')?.title).toBe('Will be rejected');

    // Mutation rejects and surfaces the server error
    await expect(mutationPromise).rejects.toThrow(/409/);

    // Cache rolled back cleanly to exact pre-mutation state
    expect(detail.data()).toEqual(preMutationTask);
    expect(openList.data()?.items.find((t) => t.id === 'task-1')?.title).toBe(
      preMutationTask.title,
    );

    const types = client.getTimeline().map((e) => e.type);
    expect(types).toContain('optimistic:apply');
    expect(types).toContain('mutation:error');
    expect(types).toContain('optimistic:rollback');

    detail.unsubscribe();
    openList.unsubscribe();
  });

  it('settles on latest authoritative server truth when an in-flight refetch completes during a pending optimistic mutation that later fails', async () => {
    const client = createSpikeClient();
    let fetchCount = 0;
    const secondFetch = createDeferred<Task>();
    const mutationDeferred = createDeferred<Task>();

    const initialTask: Task = {
      id: 'task-1',
      title: 'V1 initial',
      status: 'open',
      updatedAt: '2026-01-01T00:00:00.000Z',
      version: 1,
    };
    const newerServerTask: Task = {
      id: 'task-1',
      title: 'V2 newer server truth',
      status: 'open',
      updatedAt: '2026-01-01T00:01:00.000Z',
      version: 2,
    };

    const taskQuery = defineQuery({
      key: 'race.task',
      tags: [taskTags.byId('task-1')],
      fetch: async () => {
        fetchCount += 1;
        if (fetchCount === 1) {
          return initialTask;
        }
        return secondFetch.promise;
      },
    });

    const rollbackSpy = vi.fn();
    const optimisticMut = defineMutation({
      key: 'race.update',
      optimistic: (args, optStore) => {
        const snapshot = optStore.getQueryData(taskQuery);
        optStore.setQueryData(taskQuery, (prev) => (prev ? { ...prev, title: args.title } : prev));
        return { snapshot };
      },
      rollback: (_args, _err, ctx, optStore) => {
        rollbackSpy(ctx.snapshot?.title);
        // Even if custom rollback tries to restore the stale V1 snapshot, the guard must keep V2!
        if (ctx.snapshot) {
          optStore.setQueryData(taskQuery, ctx.snapshot);
        }
      },
      invalidates: [taskTags.byId('task-1')],
      mutate: (_args: { title: string }) => mutationDeferred.promise,
    });

    const reader = client.query(taskQuery);
    await waitFor(() => reader.status() === 'success');
    expect(reader.data()?.title).toBe('V1 initial');

    client.clearTimeline();

    // 1. Start an overlapping refetch
    const refetchPromise = client.invalidate(taskTags.byId('task-1'));
    expect(reader.isLoading()).toBe(true);

    // 2. While refetch is in flight, start an optimistic mutation
    const mutPromise = client.mutate(optimisticMut, { title: 'Optimistic V-bad' });
    expect(reader.data()?.title).toBe('Optimistic V-bad');

    // 3. The overlapping refetch resolves with V2 while mutation is still pending
    secondFetch.resolve(newerServerTask);
    await refetchPromise;

    // 4. Now the optimistic mutation fails
    mutationDeferred.reject(new Error('Server rejected optimistic write'));
    await expect(mutPromise).rejects.toThrow('Server rejected optimistic write');

    // Settled cache MUST hold V2 server truth — neither optimistic leakage nor stale V1 snapshot
    expect(reader.data()).toEqual(newerServerTask);
    expect(rollbackSpy).toHaveBeenCalledWith('V1 initial');

    const types = client.getTimeline().map((e) => e.type);
    expect(types.indexOf('optimistic:apply')).toBeLessThan(types.indexOf('fetch:success'));
    expect(types.indexOf('fetch:success')).toBeLessThan(types.indexOf('optimistic:rollback'));
    expect(types.indexOf('optimistic:rollback')).toBeLessThan(types.indexOf('optimistic:reconcile'));

    reader.unsubscribe();
  });

  it('settles on latest server truth when an SSE invalidation arrives during a pending optimistic mutation that fails (both before and after SSE refetch settles)', async () => {
    const client = createSpikeClient();
    const detail = client.query(api.tasks.byId, { id: 'task-1' });
    await waitFor(() => detail.status() === 'success');

    const sseChannel = client.connectSse({ url: '/api/events', coalesceMs: 10 });
    await realtime.waitForSseClients(1);
    await waitFor(() => sseChannel.isConnected());

    // Case A: SSE refetch finishes BEFORE optimistic mutation fails
    const mutA = createDeferred<Task>();
    const controlledOptimistic = defineMutation({
      key: 'tasks.controlledOptimistic',
      optimistic: (args, optStore) => {
        optStore.setQueryData(api.tasks.byId, { id: args.id }, (prev) =>
          prev ? { ...prev, title: args.title } : prev,
        );
      },
      invalidates: (args) => [taskTags.byId(args.id)],
      mutate: (_args: { id: string; title: string }) => mutA.promise,
    });

    client.clearTimeline();
    responseDelayMs = 15;

    const promiseA = client.mutate(controlledOptimistic, {
      id: 'task-1',
      title: 'Optimistic A (will fail)',
    });
    expect(detail.data()?.title).toBe('Optimistic A (will fail)');

    // Another client updates task-1 on server and SSE invalidation arrives while mutation A is pending
    store.update('task-1', { title: 'SSE Server Truth A' });
    realtime.emitSseInvalidate([taskTags.byId('task-1')]);

    // Wait for SSE refetch to complete while mutation A is still pending
    await waitFor(() =>
      client.getTimeline().some((e) => e.type === 'fetch:success'),
    );

    // Now mutation A fails
    mutA.reject(new Error('Mutation A failed'));
    await expect(promiseA).rejects.toThrow('Mutation A failed');

    expect(detail.data()?.title).toBe('SSE Server Truth A');
    expect(detail.data()?.version).toBe(2);

    const eventsA = client.getTimeline();
    const typesA = eventsA.map((e) => e.type);
    expect(typesA.indexOf('optimistic:apply')).toBeLessThan(typesA.indexOf('sse:invalidate'));
    expect(typesA.indexOf('sse:invalidate')).toBeLessThan(typesA.indexOf('fetch:success'));
    expect(typesA.indexOf('fetch:success')).toBeLessThan(typesA.indexOf('optimistic:rollback'));
    expect(typesA.indexOf('optimistic:rollback')).toBeLessThan(
      typesA.indexOf('optimistic:reconcile'),
    );
    expect(formatTimeline(eventsA)).toContain('[optimistic:rollback]');
    expect(formatTimeline(eventsA)).toContain('[optimistic:reconcile]');

    // Case B: Optimistic mutation fails BEFORE the SSE-triggered refetch finishes
    const mutB = createDeferred<Task>();
    const controlledOptimisticB = defineMutation({
      key: 'tasks.controlledOptimisticB',
      optimistic: (args, optStore) => {
        optStore.setQueryData(api.tasks.byId, { id: args.id }, (prev) =>
          prev ? { ...prev, title: args.title } : prev,
        );
      },
      invalidates: (args) => [taskTags.byId(args.id)],
      mutate: (_args: { id: string; title: string }) => mutB.promise,
    });

    client.clearTimeline();
    responseDelayMs = 120;

    const promiseB = client.mutate(controlledOptimisticB, {
      id: 'task-1',
      title: 'Optimistic B (will fail early)',
    });
    expect(detail.data()?.title).toBe('Optimistic B (will fail early)');

    store.update('task-1', { title: 'SSE Server Truth B' });
    realtime.emitSseInvalidate([taskTags.byId('task-1')]);

    // Wait until SSE refetch has started (in flight)
    await waitFor(() => client.getTimeline().some((e) => e.type === 'fetch:start'));

    // Mutation B fails while SSE refetch is still in flight
    mutB.reject(new Error('Mutation B failed'));
    await expect(promiseB).rejects.toThrow('Mutation B failed');

    // Once SSE refetch completes, cache settles on SSE Server Truth B
    await waitFor(() => detail.data()?.title === 'SSE Server Truth B' && !detail.isLoading());
    expect(detail.data()?.version).toBe(3);

    const typesB = client.getTimeline().map((e) => e.type);
    expect(typesB.indexOf('optimistic:apply')).toBeLessThan(typesB.indexOf('sse:invalidate'));
    expect(typesB.indexOf('sse:invalidate')).toBeLessThan(typesB.indexOf('optimistic:rollback'));
    expect(typesB.indexOf('optimistic:rollback')).toBeLessThan(typesB.indexOf('fetch:success'));
    expect(typesB.indexOf('fetch:success')).toBeLessThan(typesB.indexOf('optimistic:reconcile'));

    sseChannel.disconnect();
    detail.unsubscribe();
  });

  it('preserves a second concurrent optimistic mutation when the first optimistic mutation fails and rolls back', async () => {
    const client = createSpikeClient();
    const mut1 = createDeferred<Task>();
    const mut2 = createDeferred<Task>();

    const initialTask: Task = {
      id: 'task-1',
      title: 'Original',
      status: 'open',
      updatedAt: '2026-01-01T00:00:00.000Z',
      version: 1,
    };
    let serverTask: Task = initialTask;

    const taskQuery = defineQuery({
      key: 'concurrent.task',
      tags: [taskTags.byId('task-1')],
      fetch: async () => serverTask,
    });

    const editTitle = defineMutation({
      key: 'concurrent.editTitle',
      optimistic: (title, optStore) => {
        optStore.setQueryData(taskQuery, (prev) => (prev ? { ...prev, title } : prev));
      },
      invalidates: [taskTags.byId('task-1')],
      mutate: (_title: string) => mut1.promise,
    });

    const toggleStatus = defineMutation({
      key: 'concurrent.toggleStatus',
      optimistic: (status, optStore) => {
        optStore.setQueryData(taskQuery, (prev) => (prev ? { ...prev, status } : prev));
      },
      invalidates: [taskTags.byId('task-1')],
      mutate: (_status: 'open' | 'done') => mut2.promise,
    });

    const reader = client.query(taskQuery);
    await waitFor(() => reader.status() === 'success');

    const p1 = client.mutate(editTitle, 'Bad Title');
    const p2 = client.mutate(toggleStatus, 'done');

    // Both optimistic layers visible simultaneously
    expect(reader.data()?.title).toBe('Bad Title');
    expect(reader.data()?.status).toBe('done');

    // First mutation fails -> its title change rolls back, second mutation's status remains
    mut1.reject(new Error('Title rejected'));
    await expect(p1).rejects.toThrow('Title rejected');
    expect(reader.data()?.title).toBe('Original');
    expect(reader.data()?.status).toBe('done');

    // Second mutation succeeds -> server truth reconciles
    serverTask = { ...initialTask, status: 'done', version: 2 };
    mut2.resolve(serverTask);
    await p2;
    expect(reader.data()).toEqual(serverTask);

    reader.unsubscribe();
  });
});
