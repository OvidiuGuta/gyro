import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { setupWorker } from 'msw/browser';
import { api, taskTags } from '../domain/api';
import type { WsTaskMessage } from '../domain/realtime';
import type { Task } from '../domain/task';
import { createTaskHandlers } from '../mock/handlers';
import { createRealtimeMockHub } from '../mock/realtime';
import { createTaskStore } from '../mock/task-store';
import { createSpikeClient, formatTimeline } from './client';
import { defineQuery } from './define';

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

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe('SpikeClient — SSE burst coalescing and WebSocket direct cache writes', () => {
  const store = createTaskStore();
  const realtime = createRealtimeMockHub();
  const requests: Array<{ method: string; url: string }> = [];
  let responseDelayMs = 20;

  const worker = setupWorker(
    ...createTaskHandlers(store, {
      delayMs: () => responseDelayMs,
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
  });

  afterAll(() => {
    worker.stop();
  });

  it('connects to MSW SSE /api/events and refetches every active query matching invalidated tags', async () => {
    const client = createSpikeClient();
    const detail = client.query(api.tasks.byId, { id: 'task-1' });
    const openList = client.query(api.tasks.listFiltered, { status: 'open' });
    const doneList = client.query(api.tasks.listFiltered, { status: 'done' });

    await waitFor(
      () =>
        detail.status() === 'success' &&
        openList.status() === 'success' &&
        doneList.status() === 'success',
    );

    const sseChannel = client.connectSse({ url: '/api/events', coalesceMs: 30 });
    await realtime.waitForSseClients(1);
    await waitFor(() => sseChannel.isConnected());

    requests.length = 0;
    client.clearTimeline();

    // Mutate server store out of band and push SSE invalidation for task-1 and open list
    store.update('task-1', { title: 'SSE refreshed title' });
    realtime.emitSseInvalidate([taskTags.byId('task-1'), taskTags.byStatus('open')]);

    await waitFor(
      () =>
        detail.data()?.title === 'SSE refreshed title' &&
        openList.data()?.items.find((t) => t.id === 'task-1')?.title === 'SSE refreshed title',
    );

    // Only detail and openList refetched; doneList untouched
    expect(requests.filter((r) => r.method === 'GET')).toHaveLength(2);
    expect(requests.some((r) => r.url.includes('status=done'))).toBe(false);

    sseChannel.disconnect();
    detail.unsubscribe();
    openList.unsubscribe();
    doneList.unsubscribe();
  });

  it('coalesces a burst of 10 rapid SSE invalidations within 50ms into at most 1 REST refetch when idle', async () => {
    const client = createSpikeClient();
    const detail = client.query(api.tasks.byId, { id: 'task-1' });
    await waitFor(() => detail.status() === 'success');

    const sseChannel = client.connectSse({ url: '/api/events', coalesceMs: 60 });
    await realtime.waitForSseClients(1);
    await waitFor(() => sseChannel.isConnected());

    requests.length = 0;
    client.clearTimeline();

    // Update store and fire 10 rapid SSE invalidations within ~40ms
    store.update('task-1', { title: 'After idle burst' });
    await realtime.emitSseBurst([taskTags.byId('task-1')], 10, 4);

    await waitFor(() => detail.data()?.title === 'After idle burst');
    // Allow any stray refetches to settle if coalescing were broken
    await sleep(120);

    const getRequests = requests.filter((r) => r.method === 'GET');
    expect(getRequests).toHaveLength(1);
    expect(detail.data()?.title).toBe('After idle burst');

    const coalesceEvents = client
      .getTimeline()
      .filter((event) => event.type === 'invalidate:coalesce');
    expect(coalesceEvents.length).toBeGreaterThanOrEqual(1);

    sseChannel.disconnect();
    detail.unsubscribe();
  });

  it('coalesces a burst of 10 rapid SSE invalidations within 50ms into at most 1 trailing refetch when a fetch is already in flight', async () => {
    const client = createSpikeClient();
    const detail = client.query(api.tasks.byId, { id: 'task-1' });
    await waitFor(() => detail.status() === 'success');

    const sseChannel = client.connectSse({ url: '/api/events', coalesceMs: 30 });
    await realtime.waitForSseClients(1);
    await waitFor(() => sseChannel.isConnected());

    requests.length = 0;
    client.clearTimeline();

    // Slow down responses so the first refetch stays in flight while the 10-event burst arrives
    responseDelayMs = 120;
    store.update('task-1', { title: 'In-flight v2' });
    const inFlightInvalidation = client.invalidate(taskTags.byId('task-1'));

    await waitFor(() => detail.isLoading());

    // While v2 fetch is in flight, server advances to v3 and emits a 10-event SSE burst within 50ms
    store.update('task-1', { title: 'Trailing v3' });
    await realtime.emitSseBurst([taskTags.byId('task-1')], 10, 3);

    await inFlightInvalidation;
    await waitFor(() => detail.data()?.title === 'Trailing v3' && !detail.isLoading());
    await sleep(100);

    // 1 initial in-flight refetch + 1 coalesced trailing refetch = 2 total GETs
    const getRequests = requests.filter((r) => r.method === 'GET');
    expect(getRequests).toHaveLength(2);
    expect(detail.data()?.title).toBe('Trailing v3');

    const trailingCoalesce = client
      .getTimeline()
      .filter(
        (event) => event.type === 'invalidate:coalesce' && event.detail?.includes('trailing'),
      );
    expect(trailingCoalesce.length).toBeGreaterThanOrEqual(1);

    sseChannel.disconnect();
    detail.unsubscribe();
  });

  it('receives WebSocket domain updates from MSW ws/updates and updates subscribed query signals via setQueryData with zero REST refetch', async () => {
    const client = createSpikeClient();
    const detail = client.query(api.tasks.byId, { id: 'task-1' });
    const openList = client.query(api.tasks.listFiltered, { status: 'open' });

    await waitFor(() => detail.status() === 'success' && openList.status() === 'success');

    const wsChannel = client.connectWebSocket<WsTaskMessage>({
      url: '/ws/updates',
      onMessage: (message) => {
        if (message.type === 'taskUpdated') {
          client.setQueryData(api.tasks.byId, { id: message.task.id }, message.task);
          client.setQueryData(api.tasks.listFiltered, { status: 'open' }, (prev) =>
            prev
              ? {
                  ...prev,
                  items: prev.items.map((item) =>
                    item.id === message.task.id ? message.task : item,
                  ),
                }
              : undefined,
          );
        }
      },
    });

    await realtime.waitForWsClients(1);
    await waitFor(() => wsChannel.isConnected());

    requests.length = 0;
    client.clearTimeline();

    const pushedTask: Task = {
      ...(detail.data() as Task),
      title: 'Pushed directly via WebSocket',
      version: 99,
    };

    realtime.emitWsMessage({ type: 'taskUpdated', task: pushedTask });

    await waitFor(() => detail.data()?.title === 'Pushed directly via WebSocket');

    expect(detail.data()?.version).toBe(99);
    expect(openList.data()?.items.find((t) => t.id === 'task-1')?.title).toBe(
      'Pushed directly via WebSocket',
    );
    // Zero REST refetches triggered
    expect(requests).toHaveLength(0);

    wsChannel.disconnect();
    detail.unsubscribe();
    openList.unsubscribe();
  });

  it('stops further SSE and WebSocket updates cleanly after disconnect without leaking listeners', async () => {
    const client = createSpikeClient();
    const detail = client.query(api.tasks.byId, { id: 'task-1' });
    await waitFor(() => detail.status() === 'success');

    const wsHandler = vi.fn();
    const sseChannel = client.connectSse({ url: '/api/events', coalesceMs: 20 });
    const wsChannel = client.connectWebSocket<WsTaskMessage>({
      url: '/ws/updates',
      onMessage: wsHandler,
    });

    await realtime.waitForSseClients(1);
    await realtime.waitForWsClients(1);
    await waitFor(() => sseChannel.isConnected() && wsChannel.isConnected());

    sseChannel.disconnect();
    wsChannel.disconnect();
    // Idempotent second disconnect
    sseChannel.disconnect();
    wsChannel.disconnect();

    expect(sseChannel.isConnected()).toBe(false);
    expect(wsChannel.isConnected()).toBe(false);

    requests.length = 0;
    client.clearTimeline();

    store.update('task-1', { title: 'Should not be observed' });
    realtime.emitSseInvalidate([taskTags.byId('task-1')]);
    realtime.emitWsMessage({
      type: 'taskUpdated',
      task: { ...(detail.data() as Task), title: 'WS should not be observed', version: 50 },
    });

    await sleep(100);

    expect(requests).toHaveLength(0);
    expect(wsHandler).not.toHaveBeenCalled();
    expect(detail.data()?.title).toBe('Design tag invalidation contract');

    detail.unsubscribe();
  });

  it('distinguishes SSE invalidation arrivals, coalesced bursts, WebSocket direct cache writes, and resulting REST fetches in the structured timeline', async () => {
    const client = createSpikeClient();
    const detail = client.query(api.tasks.byId, { id: 'task-1' });
    await waitFor(() => detail.status() === 'success');

    const sseChannel = client.connectSse({ url: '/api/events', coalesceMs: 50 });
    const wsChannel = client.connectWebSocket<WsTaskMessage>({
      url: '/ws/updates',
      onMessage: (message) => {
        if (message.type === 'taskUpdated') {
          client.setQueryData(api.tasks.byId, { id: message.task.id }, message.task);
        }
      },
    });

    await realtime.waitForSseClients(1);
    await realtime.waitForWsClients(1);
    await waitFor(() => sseChannel.isConnected() && wsChannel.isConnected());

    client.clearTimeline();

    // 1. SSE burst -> sse:invalidate, invalidate:coalesce, invalidate, fetch:start, fetch:success
    store.update('task-1', { title: 'Timeline SSE update' });
    await realtime.emitSseBurst([taskTags.byId('task-1')], 3, 2);
    await waitFor(() => detail.data()?.title === 'Timeline SSE update');

    // 2. WebSocket push -> ws:message, cache:write (no fetch)
    realtime.emitWsMessage({
      type: 'taskUpdated',
      task: { ...(detail.data() as Task), title: 'Timeline WS update', version: 10 },
    });
    await waitFor(() => detail.data()?.title === 'Timeline WS update');

    const events = client.getTimeline();
    const types = events.map((e) => e.type);

    expect(types).toContain('sse:invalidate');
    expect(types).toContain('invalidate:coalesce');
    expect(types).toContain('fetch:start');
    expect(types).toContain('fetch:success');
    expect(types).toContain('ws:message');
    expect(types).toContain('cache:write');

    const formatted = formatTimeline(events);
    expect(formatted).toContain('[sse:invalidate]');
    expect(formatted).toContain('[invalidate:coalesce]');
    expect(formatted).toContain('[ws:message]');
    expect(formatted).toContain('[cache:write]');
    expect(formatted).toContain('[fetch:start]');

    sseChannel.disconnect();
    wsChannel.disconnect();
    detail.unsubscribe();
  });

  it('supports direct setQueryData on zero-arg and parameterized queries without triggering a fetch', async () => {
    const client = createSpikeClient();
    const fetchSpy = vi.fn(async () => ({ count: 1 }));

    const counterQuery = defineQuery({
      key: 'test.counter',
      fetch: fetchSpy,
    });

    const reader = client.query(counterQuery);
    await waitFor(() => reader.status() === 'success');
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    client.setQueryData(counterQuery, { count: 42 });
    expect(reader.data()).toEqual({ count: 42 });
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    client.setQueryData(counterQuery, (prev) => ({ count: (prev?.count ?? 0) + 1 }));
    expect(reader.data()).toEqual({ count: 43 });
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    reader.unsubscribe();
  });
});
