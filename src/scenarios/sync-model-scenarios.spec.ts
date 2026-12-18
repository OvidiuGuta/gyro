import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { setupWorker } from 'msw/browser';
import { api, taskTags } from '../domain/api';
import type { WsTaskMessage } from '../domain/realtime';
import type { Task, TaskSummary } from '../domain/task';
import { createSpikeClient, formatTimeline } from '../engine/client';
import { defineQuery } from '../engine/define';
import { createTaskHandlers, type RequestLogEntry, type SimulatedFailure } from '../mock/handlers';
import { createRealtimeMockHub } from '../mock/realtime';
import { createTaskStore, DEFAULT_SEED_TASKS } from '../mock/task-store';

function waitFor(predicate: () => boolean, timeoutMs = 3000): Promise<void> {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const check = () => {
      if (predicate()) {
        resolve();
        return;
      }
      if (Date.now() - start > timeoutMs) {
        reject(new Error('Timed out waiting for scenario condition'));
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

function makePaginatedSeedTasks(count: number): Task[] {
  return Array.from({ length: count }, (_, idx) => {
    const n = idx + 1;
    return {
      id: `task-${n}`,
      title: `Task ${n}`,
      status: n % 3 === 0 ? 'done' : 'open',
      updatedAt: `2026-01-01T10:${String(n).padStart(2, '0')}:00.000Z`,
      version: 1,
    };
  });
}

function logScenarioTimeline(
  scenarioName: string,
  timelineText: string,
  metrics?: Record<string, string | number | boolean>,
): void {
  const metricLine = metrics
    ? `\nMetrics: ${Object.entries(metrics)
        .map(([k, v]) => `${k}=${String(v)}`)
        .join(', ')}`
    : '';
  console.info(`\n=== ${scenarioName} ===${metricLine}\n${timelineText}\n`);
}

describe('Sync model spike — 8 end-to-end scenarios at public client + MSW seam', () => {
  const store = createTaskStore(DEFAULT_SEED_TASKS);
  const realtime = createRealtimeMockHub();
  const requests: RequestLogEntry[] = [];
  let responseDelayMs = 15;
  let failureRule: ((entry: RequestLogEntry) => boolean | SimulatedFailure) | null = null;

  const worker = setupWorker(
    ...createTaskHandlers(store, {
      delayMs: () => responseDelayMs,
      onRequest: (entry) => {
        requests.push(entry);
      },
      shouldFail: (entry) => (failureRule ? failureRule(entry) : false),
    }),
    ...realtime.handlers,
  );

  beforeAll(async () => {
    await worker.start({ quiet: true });
  });

  const activeCleanups: Array<() => void> = [];
  const track = <T extends { unsubscribe?: () => void; disconnect?: () => void }>(handle: T): T => {
    activeCleanups.push(() => {
      handle.unsubscribe?.();
      handle.disconnect?.();
    });
    return handle;
  };

  afterEach(() => {
    while (activeCleanups.length > 0) {
      activeCleanups.pop()?.();
    }
    realtime.reset();
    store.reset(DEFAULT_SEED_TASKS);
    requests.length = 0;
    responseDelayMs = 15;
    failureRule = null;
  });

  afterAll(() => {
    worker.stop();
  });

  // ---------------------------------------------------------------------------
  // Baseline Scenario 1: Shared cache & request deduplication
  // ---------------------------------------------------------------------------
  it('Baseline 1: deduplicates concurrent subscribers and shares reactive cache updates cleanly', async () => {
    const client = createSpikeClient();

    const subA = client.query(api.tasks.listFiltered, { status: 'open' });
    const subB = client.query(api.tasks.listFiltered, { status: 'open' });

    const seenByA: number[] = [];
    const seenByB: number[] = [];
    subA.data.subscribe((res) => {
      if (res) {
        seenByA.push(res.items.length);
      }
    });
    subB.data.subscribe((res) => {
      if (res) {
        seenByB.push(res.items.length);
      }
    });

    expect(subA.isLoading()).toBe(true);
    expect(subB.isLoading()).toBe(true);

    await waitFor(() => subA.status() === 'success' && subB.status() === 'success');

    // Exactly 1 REST GET request served both concurrent subscribers
    const getRequests = requests.filter((r) => r.method === 'GET');
    expect(getRequests).toHaveLength(1);
    expect(subA.data()?.items.map((t) => t.id)).toEqual(['task-1', 'task-2', 'task-4', 'task-5']);
    expect(subB.data()?.items.map((t) => t.id)).toEqual(subA.data()?.items.map((t) => t.id));
    expect(seenByA).toEqual([4]);
    expect(seenByB).toEqual([4]);

    // A third subscriber joins warm cache with zero extra requests
    const subC = client.query(api.tasks.listFiltered, { status: 'open' });
    expect(subC.status()).toBe('success');
    expect(subC.data()?.items).toHaveLength(4);
    expect(requests.filter((r) => r.method === 'GET')).toHaveLength(1);

    // Unsubscribing all readers drops active tracking cleanly
    subA.unsubscribe();
    subB.unsubscribe();
    subC.unsubscribe();

    const timeline = client.getTimeline();
    expect(timeline.some((e) => e.type === 'dedup:join')).toBe(true);
    expect(timeline.some((e) => e.type === 'cache:hit')).toBe(true);
    expect(timeline.some((e) => e.type === 'entry:inactive')).toBe(true);

    logScenarioTimeline('Baseline 1 — Shared cache & deduplication', formatTimeline(timeline), {
      subscribers: 3,
      getRequests: getRequests.length,
    });
  });

  // ---------------------------------------------------------------------------
  // Baseline Scenario 2: Cross-query mutation invalidation
  // ---------------------------------------------------------------------------
  it('Baseline 2: mutating and creating tasks invalidates detail, relevant lists, and summary in one flow', async () => {
    const client = createSpikeClient();

    const detail = client.query(api.tasks.byId, { id: 'task-1' });
    const openList = client.query(api.tasks.listFiltered, { status: 'open' });
    const summary = client.query(api.tasks.summary);
    const dormantDetail = client.query(api.tasks.byId, { id: 'task-2' });

    await waitFor(
      () =>
        detail.status() === 'success' &&
        openList.status() === 'success' &&
        summary.status() === 'success' &&
        dormantDetail.status() === 'success',
    );

    // Unsubscribe task-2 detail so we verify unsubscribed entries do not background-fetch
    dormantDetail.unsubscribe();

    requests.length = 0;
    client.clearTimeline();

    // Create a new open task — invalidates open list and summary (not task-1 detail)
    const created = await client.mutate(api.tasks.create, {
      title: 'Ship verified sync model',
      status: 'open',
    });
    expect(created.status).toBe('open');
    expect(openList.data()?.items.some((t) => t.id === created.id)).toBe(true);
    expect(summary.data()).toEqual({ total: 7, open: 5, done: 2 });

    const getsAfterCreate = requests.filter((r) => r.method === 'GET');
    expect(getsAfterCreate).toHaveLength(2);
    expect(getsAfterCreate.some((r) => r.url.includes('/api/tasks/task-1'))).toBe(false);

    // Edit task-1 status to 'done' — invalidates task-1 detail, open list, and summary
    requests.length = 0;
    await client.mutate(api.tasks.update, {
      id: 'task-1',
      title: 'Sync model confirmed',
      status: 'done',
    });

    expect(detail.data()?.title).toBe('Sync model confirmed');
    expect(detail.data()?.status).toBe('done');
    expect(openList.data()?.items.some((t) => t.id === 'task-1')).toBe(false);
    expect(summary.data()).toEqual({ total: 7, open: 4, done: 3 });

    const getsAfterUpdate = requests.filter((r) => r.method === 'GET');
    expect(getsAfterUpdate).toHaveLength(3);
    expect(getsAfterUpdate.some((r) => r.url.includes('/api/tasks/task-2'))).toBe(false);

    const timeline = client.getTimeline();
    expect(timeline.filter((e) => e.type === 'mutation:success')).toHaveLength(2);
    expect(timeline.filter((e) => e.type === 'invalidate')).toHaveLength(2);

    logScenarioTimeline('Baseline 2 — Cross-query mutation invalidation', formatTimeline(timeline), {
      getsAfterCreate: getsAfterCreate.length,
      getsAfterUpdate: getsAfterUpdate.length,
    });

    detail.unsubscribe();
    openList.unsubscribe();
    summary.unsubscribe();
  });

  // ---------------------------------------------------------------------------
  // Baseline Scenario 3: Polling with in-flight coalescing & unsubscribe cleanup
  // ---------------------------------------------------------------------------
  it('Baseline 3: polls an active query on interval, coalesces with in-flight fetches, and stops on unsubscribe', async () => {
    responseDelayMs = 45;
    const polledSummary = defineQuery({
      key: 'tasks.summary.polled',
      tags: () => [taskTags.summary()],
      pollIntervalMs: 30,
      fetch: async (_args: void, ctx) => {
        const response = await fetch('/api/tasks/summary', { signal: ctx.signal });
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }
        return (await response.json()) as TaskSummary;
      },
    });

    const client = createSpikeClient();
    const summaryHandle = track(client.query(polledSummary));

    await waitFor(() => summaryHandle.status() === 'success');
    expect(summaryHandle.data()).toEqual({ total: 6, open: 4, done: 2 });

    // Mutate server out of band and wait for polling to observe it
    store.create({ title: 'Detected by polling', status: 'open' });
    await waitFor(() => summaryHandle.data()?.total === 7);

    // At least one poll tick should have coalesced while a 45ms fetch was in flight on a 30ms interval
    await waitFor(() => client.getTimeline().some((e) => e.type === 'poll:coalesce'));

    const timelineBeforeUnsub = client.getTimeline();
    expect(timelineBeforeUnsub.some((e) => e.type === 'poll:tick')).toBe(true);
    expect(timelineBeforeUnsub.some((e) => e.type === 'poll:coalesce')).toBe(true);

    // Unsubscribe stops further polling ticks and network fetches
    summaryHandle.unsubscribe();
    await sleep(60); // let any aborted/settling microtasks clear
    const requestsAfterUnsub = requests.length;
    const ticksAfterUnsub = client.getTimeline().filter((e) => e.type === 'poll:tick').length;

    await sleep(110);
    expect(requests.length).toBe(requestsAfterUnsub);
    expect(client.getTimeline().filter((e) => e.type === 'poll:tick')).toHaveLength(ticksAfterUnsub);

    logScenarioTimeline(
      'Baseline 3 — Polling with coalescing & unsubscribe cleanup',
      formatTimeline(client.getTimeline()),
      {
        pollTicks: ticksAfterUnsub,
        coalescedTicks: client.getTimeline().filter((e) => e.type === 'poll:coalesce').length,
        totalRequests: requests.length,
      },
    );
  });

  // ---------------------------------------------------------------------------
  // Baseline Scenario 4: Realtime SSE invalidation + WebSocket direct cache write
  // ---------------------------------------------------------------------------
  it('Baseline 4: drives refetches from SSE invalidations and direct cache writes from WebSocket side by side', async () => {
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

    const sseChannel = client.connectSse({ url: '/api/events', coalesceMs: 25 });
    const wsChannel = client.connectWebSocket<WsTaskMessage>({
      url: '/ws/updates',
      onMessage: (message) => {
        if (message.type === 'taskUpdated') {
          client.setQueryData(api.tasks.byId, { id: message.task.id }, message.task);
        }
      },
    });

    await Promise.all([realtime.waitForSseClients(1), realtime.waitForWsClients(1)]);
    await waitFor(() => sseChannel.isConnected() && wsChannel.isConnected());

    requests.length = 0;
    client.clearTimeline();

    // Part A: SSE stale-tag invalidation triggers targeted REST refetch
    store.update('task-1', { title: 'Updated via SSE invalidation' });
    realtime.emitSseInvalidate([taskTags.byId('task-1'), taskTags.byStatus('open')]);

    await waitFor(
      () =>
        detail.data()?.title === 'Updated via SSE invalidation' &&
        openList.data()?.items.find((t) => t.id === 'task-1')?.title ===
          'Updated via SSE invalidation',
    );
    const getsAfterSse = requests.filter((r) => r.method === 'GET');
    expect(getsAfterSse).toHaveLength(2);
    expect(getsAfterSse.some((r) => r.url.includes('status=done'))).toBe(false);

    // Part B: WebSocket direct cache write updates signal immediately with 0 REST refetches
    const pushedTask: Task = {
      ...detail.data()!,
      title: 'Pushed directly over WebSocket',
      version: detail.data()!.version + 1,
    };
    realtime.emitWsMessage({ type: 'taskUpdated', task: pushedTask });

    await waitFor(() => detail.data()?.title === 'Pushed directly over WebSocket');
    expect(requests.filter((r) => r.method === 'GET')).toHaveLength(2);

    // Disconnect stops further updates cleanly
    sseChannel.disconnect();
    wsChannel.disconnect();
    expect(sseChannel.isConnected()).toBe(false);
    expect(wsChannel.isConnected()).toBe(false);

    realtime.emitWsMessage({
      type: 'taskUpdated',
      task: { ...pushedTask, title: 'Should not arrive after disconnect' },
    });
    await sleep(40);
    expect(detail.data()?.title).toBe('Pushed directly over WebSocket');

    const timeline = client.getTimeline();
    expect(timeline.some((e) => e.type === 'sse:invalidate')).toBe(true);
    expect(timeline.some((e) => e.type === 'ws:message')).toBe(true);
    expect(timeline.some((e) => e.type === 'cache:write')).toBe(true);

    logScenarioTimeline(
      'Baseline 4 — Realtime SSE invalidation + WebSocket direct cache write',
      formatTimeline(timeline),
      {
        sseRefetches: getsAfterSse.length,
        wsRefetches: requests.filter((r) => r.method === 'GET').length - getsAfterSse.length,
      },
    );

    detail.unsubscribe();
    openList.unsubscribe();
    doneList.unsubscribe();
  });

  // ---------------------------------------------------------------------------
  // Stress Scenario 1: Filtered over-invalidation (docs/stress-criteria.md §1)
  // ---------------------------------------------------------------------------
  it('Stress 1: avoids refetching status=done under fine-grained tags and measures coarse tag over-invalidation', async () => {
    // 1A: Fine-grained parameterized tags (api.tasks.listFiltered)
    const fineClient = createSpikeClient();
    const fineOpen = fineClient.query(api.tasks.listFiltered, { status: 'open' });
    const fineDone = fineClient.query(api.tasks.listFiltered, { status: 'done' });
    const fineDetail = fineClient.query(api.tasks.byId, { id: 'task-1' });
    const fineSummary = fineClient.query(api.tasks.summary);

    await waitFor(
      () =>
        fineOpen.status() === 'success' &&
        fineDone.status() === 'success' &&
        fineDetail.status() === 'success' &&
        fineSummary.status() === 'success',
    );

    requests.length = 0;
    fineClient.clearTimeline();

    await fineClient.mutate(api.tasks.update, {
      id: 'task-1',
      title: 'Fine-grained title edit',
    });

    const fineGets = requests.filter((r) => r.method === 'GET');
    const fineDoneFetches = fineGets.filter((r) => r.url.includes('status=done')).length;
    const fineOpenFetches = fineGets.filter((r) => r.url.includes('status=open')).length;

    expect(fineOpen.data()?.items.find((t) => t.id === 'task-1')?.title).toBe(
      'Fine-grained title edit',
    );
    expect(fineDetail.data()?.title).toBe('Fine-grained title edit');
    expect(fineOpenFetches).toBe(1);
    expect(fineDoneFetches).toBe(0);

    const fineTimeline = formatTimeline(fineClient.getTimeline());
    fineOpen.unsubscribe();
    fineDone.unsubscribe();
    fineDetail.unsubscribe();
    fineSummary.unsubscribe();

    // 1B: Coarse tag comparison (api.tasks.list includes taskTags.all())
    store.reset(DEFAULT_SEED_TASKS);
    const coarseClient = createSpikeClient();
    const coarseOpen = coarseClient.query(api.tasks.list, { status: 'open' });
    const coarseDone = coarseClient.query(api.tasks.list, { status: 'done' });
    const coarseDetail = coarseClient.query(api.tasks.byId, { id: 'task-1' });
    const coarseSummary = coarseClient.query(api.tasks.summary);

    await waitFor(
      () =>
        coarseOpen.status() === 'success' &&
        coarseDone.status() === 'success' &&
        coarseDetail.status() === 'success' &&
        coarseSummary.status() === 'success',
    );

    requests.length = 0;
    coarseClient.clearTimeline();

    await coarseClient.mutate(api.tasks.update, {
      id: 'task-1',
      title: 'Coarse-tag title edit',
    });

    const coarseGets = requests.filter((r) => r.method === 'GET');
    const coarseDoneFetches = coarseGets.filter((r) => r.url.includes('status=done')).length;
    expect(coarseDoneFetches).toBe(1); // Explicitly demonstrates the unnecessary refetch

    logScenarioTimeline(
      'Stress 1 — Filtered over-invalidation (fine vs coarse)',
      `-- Fine-grained timeline --\n${fineTimeline}\n-- Coarse timeline --\n${formatTimeline(coarseClient.getTimeline())}`,
      {
        fineDoneRefetches: fineDoneFetches,
        coarseDoneRefetches: coarseDoneFetches,
        extraUnnecessaryFetches: coarseDoneFetches - fineDoneFetches,
      },
    );

    coarseOpen.unsubscribe();
    coarseDone.unsubscribe();
    coarseDetail.unsubscribe();
    coarseSummary.unsubscribe();
  });

  // ---------------------------------------------------------------------------
  // Stress Scenario 2: SSE event burst (docs/stress-criteria.md §2)
  // ---------------------------------------------------------------------------
  it('Stress 2: coalesces a 10-event SSE burst within 50ms into <=1 idle refetch and <=1 trailing refetch when in flight', async () => {
    // 2A: Idle burst
    const idleClient = createSpikeClient();
    const idleDetail = idleClient.query(api.tasks.byId, { id: 'task-1' });
    await waitFor(() => idleDetail.status() === 'success');

    const idleSse = idleClient.connectSse({ url: '/api/events', coalesceMs: 60 });
    await realtime.waitForSseClients(1);
    await waitFor(() => idleSse.isConnected());

    requests.length = 0;
    idleClient.clearTimeline();

    store.update('task-1', { title: 'Settled after idle burst' });
    await realtime.emitSseBurst([taskTags.byId('task-1')], 10, 4);

    await waitFor(() => idleDetail.data()?.title === 'Settled after idle burst');
    await sleep(100);

    const idleGets = requests.filter((r) => r.method === 'GET');
    expect(idleGets.length).toBeLessThanOrEqual(1);
    expect(idleGets.length).toBe(1);
    expect(idleClient.getTimeline().filter((e) => e.type === 'sse:invalidate')).toHaveLength(10);
    expect(idleClient.getTimeline().some((e) => e.type === 'invalidate:coalesce')).toBe(true);

    const idleTimeline = formatTimeline(idleClient.getTimeline());
    idleSse.disconnect();
    idleDetail.unsubscribe();

    // 2B: In-flight burst
    store.reset(DEFAULT_SEED_TASKS);
    realtime.reset();
    responseDelayMs = 120;

    const inFlightClient = createSpikeClient();
    const inFlightDetail = inFlightClient.query(api.tasks.byId, { id: 'task-1' });
    await waitFor(() => inFlightDetail.status() === 'success');

    const inFlightSse = inFlightClient.connectSse({ url: '/api/events', coalesceMs: 25 });
    await realtime.waitForSseClients(1);
    await waitFor(() => inFlightSse.isConnected());

    requests.length = 0;
    inFlightClient.clearTimeline();

    // Trigger an initial in-flight refetch
    store.update('task-1', { title: 'Version during in-flight fetch' });
    const firstInvalidation = inFlightClient.invalidate(taskTags.byId('task-1'));
    await waitFor(() => requests.filter((r) => r.method === 'GET').length === 1);

    // While fetch #1 is still in flight, mutate server again and fire 10 SSE events within 40ms
    store.update('task-1', { title: 'Latest after in-flight burst' });
    await realtime.emitSseBurst([taskTags.byId('task-1')], 10, 4);

    await firstInvalidation;
    await waitFor(() => inFlightDetail.data()?.title === 'Latest after in-flight burst');
    await sleep(150);

    const inFlightGets = requests.filter((r) => r.method === 'GET');
    // 1 initial in-flight fetch + at most 1 trailing refetch = 2 total
    expect(inFlightGets).toHaveLength(2);
    expect(inFlightDetail.data()?.title).toBe('Latest after in-flight burst');

    logScenarioTimeline(
      'Stress 2 — 10-event SSE burst coalescing (idle & in-flight)',
      `-- Idle burst timeline --\n${idleTimeline}\n-- In-flight burst timeline --\n${formatTimeline(inFlightClient.getTimeline())}`,
      {
        idleBurstFetches: idleGets.length,
        inFlightTotalFetches: inFlightGets.length,
        trailingFetches: inFlightGets.length - 1,
      },
    );

    inFlightSse.disconnect();
    inFlightDetail.unsubscribe();
  });

  // ---------------------------------------------------------------------------
  // Stress Scenario 3: Optimistic update rollback race (docs/stress-criteria.md §3)
  // ---------------------------------------------------------------------------
  it('Stress 3: settles on latest server truth when a failed optimistic write overlaps an in-flight refetch or SSE invalidation', async () => {
    // 3A: Overlapping in-flight refetch resolves with newer server data before optimistic mutation fails
    responseDelayMs = 40;
    const clientA = createSpikeClient();
    const detailA = clientA.query(api.tasks.byId, { id: 'task-1' });
    await waitFor(() => detailA.status() === 'success');

    clientA.clearTimeline();

    // Start an in-flight refetch that will return newer server truth
    store.update('task-1', { title: 'Server truth from overlapping refetch' });
    responseDelayMs = 50;
    const overlappingRefetch = clientA.invalidate(taskTags.byId('task-1'));

    // Immediately fire an optimistic mutation that will fail AFTER the refetch resolves
    failureRule = (entry) => entry.method === 'PATCH';
    responseDelayMs = 140;
    const failedMutationA = clientA.mutate(api.tasks.updateOptimistic, {
      id: 'task-1',
      title: 'Optimistic value that must not leak',
    });

    // Optimistic value is visible immediately before server responds
    expect(detailA.data()?.title).toBe('Optimistic value that must not leak');

    await overlappingRefetch;
    await expect(failedMutationA).rejects.toThrow(/HTTP 500/);

    // Rollback must reveal newer server truth — zero optimistic leakage, zero stale clobbering
    expect(detailA.data()?.title).toBe('Server truth from overlapping refetch');
    const timelineA = formatTimeline(clientA.getTimeline());
    detailA.unsubscribe();

    // 3B: Incoming SSE invalidation arrives while optimistic mutation is pending and later fails
    store.reset(DEFAULT_SEED_TASKS);
    failureRule = null;
    responseDelayMs = 20;

    const clientB = createSpikeClient();
    const detailB = clientB.query(api.tasks.byId, { id: 'task-1' });
    const openListB = clientB.query(api.tasks.listFiltered, { status: 'open' });
    await waitFor(() => detailB.status() === 'success' && openListB.status() === 'success');

    const sseB = clientB.connectSse({ url: '/api/events', coalesceMs: 15 });
    await realtime.waitForSseClients(1);
    await waitFor(() => sseB.isConnected());

    clientB.clearTimeline();

    // Start failing optimistic mutation with a longer delay so SSE arrives mid-flight
    failureRule = (entry) => entry.method === 'PATCH';
    responseDelayMs = 180;
    const failedMutationB = clientB.mutate(api.tasks.updateOptimistic, {
      id: 'task-1',
      title: 'Optimistic value during SSE race',
    });

    expect(detailB.data()?.title).toBe('Optimistic value during SSE race');
    expect(openListB.data()?.items.find((t) => t.id === 'task-1')?.title).toBe(
      'Optimistic value during SSE race',
    );

    // Server changes out of band and pushes SSE invalidation while PATCH is still pending
    store.update('task-1', { title: 'Authoritative SSE server truth' });
    responseDelayMs = 20;
    realtime.emitSseInvalidate([taskTags.byId('task-1'), taskTags.byStatus('open')]);

    await expect(failedMutationB).rejects.toThrow(/HTTP 500/);

    await waitFor(
      () =>
        detailB.data()?.title === 'Authoritative SSE server truth' &&
        openListB.data()?.items.find((t) => t.id === 'task-1')?.title ===
          'Authoritative SSE server truth',
    );

    // Verify no optimistic leakage remains
    expect(detailB.data()?.title).toBe('Authoritative SSE server truth');
    expect(openListB.data()?.items.find((t) => t.id === 'task-1')?.title).toBe(
      'Authoritative SSE server truth',
    );
    expect(clientB.getTimeline().some((e) => e.type === 'optimistic:apply')).toBe(true);
    expect(clientB.getTimeline().some((e) => e.type === 'optimistic:rollback')).toBe(true);
    expect(clientB.getTimeline().some((e) => e.type === 'optimistic:reconcile')).toBe(true);

    logScenarioTimeline(
      'Stress 3 — Optimistic rollback vs overlapping refetch & SSE races',
      `-- 3A: Overlapping refetch --\n${timelineA}\n-- 3B: Overlapping SSE --\n${formatTimeline(clientB.getTimeline())}`,
      {
        settledRefetchRace: detailA.data()?.title ?? 'none',
        settledSseRace: detailB.data()?.title ?? 'none',
      },
    );

    sseB.disconnect();
    detailB.unsubscribe();
    openListB.unsubscribe();
  });

  // ---------------------------------------------------------------------------
  // Stress Scenario 4: Multi-page paginated feed consistency (docs/stress-criteria.md §4)
  // ---------------------------------------------------------------------------
  it('Stress 4: keeps 3 loaded pages consistent on delete/edit/insert with 0 duplicates, 0 dropped items, and 0 unsubscribed-page refetches', async () => {
    store.reset(makePaginatedSeedTasks(8)); // 4 pages of 2 items; page 4 remains unsubscribed
    const client = createSpikeClient();

    const feed = client.paginatedQuery(api.tasks.feed, { limit: 2 });
    await waitFor(() => feed.status() === 'success');
    await feed.loadNextPage();
    await feed.loadNextPage();

    expect(feed.pageCount()).toBe(3);
    expect(feed.hasNextPage()).toBe(true); // Page 4 exists on server but is NOT loaded
    expect(feed.items().map((t) => t.id)).toEqual([
      'task-1',
      'task-2',
      'task-3',
      'task-4',
      'task-5',
      'task-6',
    ]);

    // 4A: Delete task-2 on page 1 -> page boundaries shift cleanly, task-7 pulls into page 3
    requests.length = 0;
    client.clearTimeline();

    await client.mutate(api.tasks.remove, { id: 'task-2' });

    const getsAfterDelete = requests.filter((r) => r.method === 'GET');
    const idsAfterDelete = feed.items().map((t) => t.id);
    expect(idsAfterDelete).toEqual(['task-1', 'task-3', 'task-4', 'task-5', 'task-6', 'task-7']);
    expect(new Set(idsAfterDelete).size).toBe(idsAfterDelete.length); // 0 duplicates
    expect(getsAfterDelete).toHaveLength(3); // 3 loaded pages only; unsubscribed page 4 not fetched

    // 4B: Edit task-4 on page 2 -> updated in place with 0 duplicates or dropped items
    requests.length = 0;
    await client.mutate(api.tasks.update, { id: 'task-4', title: 'Task 4 edited' });

    const getsAfterEdit = requests.filter((r) => r.method === 'GET');
    expect(feed.items().find((t) => t.id === 'task-4')?.title).toBe('Task 4 edited');
    expect(feed.items().map((t) => t.id)).toEqual([
      'task-1',
      'task-3',
      'task-4',
      'task-5',
      'task-6',
      'task-7',
    ]);
    expect(getsAfterEdit).toHaveLength(3);

    // 4C: Insert a new task -> 3 loaded pages stay consistent and unsubscribed tail is untouched
    requests.length = 0;
    await client.mutate(api.tasks.create, { title: 'Task 9 inserted', status: 'open' });

    const getsAfterInsert = requests.filter((r) => r.method === 'GET');
    expect(feed.pageCount()).toBe(3);
    expect(feed.hasNextPage()).toBe(true);
    expect(getsAfterInsert).toHaveLength(3);

    // 4D: Unsubscribing the feed stops all future page refetches on invalidation
    feed.unsubscribe();
    requests.length = 0;
    await client.invalidate(taskTags.all());
    expect(requests.filter((r) => r.method === 'GET')).toHaveLength(0);

    const timeline = client.getTimeline();
    expect(
      timeline.some(
        (e) =>
          e.type === 'paginate:revalidate' &&
          e.detail?.includes('strategy=sequential-cursor-chain'),
      ),
    ).toBe(true);

    logScenarioTimeline(
      'Stress 4 — Multi-page paginated feed consistency (3 loaded pages)',
      formatTimeline(timeline),
      {
        deleteRefetches: getsAfterDelete.length,
        editRefetches: getsAfterEdit.length,
        insertRefetches: getsAfterInsert.length,
        unsubscribedRefetches: 0,
      },
    );
  });
});
