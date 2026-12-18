import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createSpikeClient } from '../engine/client';
import { createMockWorker } from '../mock/worker';
import { createPlaygroundController, createRequestTracker } from './controller';

function waitFor(predicate: () => boolean, timeoutMs = 3000, label = 'condition'): Promise<void> {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const check = () => {
      if (predicate()) {
        resolve();
        return;
      }
      if (Date.now() - start > timeoutMs) {
        reject(new Error(`Timed out waiting for ${label}`));
        return;
      }
      setTimeout(check, 10);
    };
    check();
  });
}

describe('PlaygroundController', () => {
  const tracker = createRequestTracker({ defaultDelayMs: 10 });
  const { worker, store, realtime } = createMockWorker(undefined, tracker.handlerOptions);

  beforeAll(async () => {
    await worker.start({ quiet: true });
  });

  afterEach(() => {
    realtime.reset();
    store.reset();
    tracker.reset();
  });

  afterAll(() => {
    worker.stop();
  });

  it('hydrates all task panels, connects SSE and WebSocket, and exposes inspector state with request counts', async () => {
    const client = createSpikeClient();
    const controller = createPlaygroundController({
      client,
      store,
      realtime,
      tracker,
    });

    await waitFor(() => {
      const state = controller.getViewState();
      return (
        state.allTasks.status === 'success' &&
        state.openTasks.status === 'success' &&
        state.doneTasks.status === 'success' &&
        state.selectedTask.status === 'success' &&
        state.summary.status === 'success' &&
        state.feed.status === 'success' &&
        state.sseConnected &&
        state.wsConnected
      );
    });

    const state = controller.getViewState();
    expect(state.allTasks.items).toHaveLength(6);
    expect(state.openTasks.items).toHaveLength(4);
    expect(state.doneTasks.items).toHaveLength(2);
    expect(state.selectedTask.task?.id).toBe('task-1');
    expect(state.summary.data).toEqual({ total: 6, open: 4, done: 2 });
    expect(state.feed.pageCount).toBe(1);
    expect(state.feed.items).toHaveLength(2);
    expect(state.feed.hasNextPage).toBe(true);

    // Inspector exposes active queries, cached entries, tag mappings, timeline, and request counts
    expect(state.inspector.entries.length).toBeGreaterThanOrEqual(6);
    expect(Object.keys(state.inspector.tagIndex)).toContain('tasks');
    expect(Object.keys(state.inspector.tagIndex)).toContain('tasks:status:open');
    expect(state.timeline.length).toBeGreaterThan(0);
    expect(state.requestTotal).toBeGreaterThanOrEqual(6);

    controller.dispose();
  });

  it('supports create, edit, delete, selectTask, and loadNextPage actions', async () => {
    const client = createSpikeClient();
    const controller = createPlaygroundController({
      client,
      store,
      realtime,
      tracker,
    });

    await waitFor(
      () =>
        controller.getViewState().allTasks.status === 'success' &&
        controller.getViewState().feed.status === 'success',
    );

    const created = await controller.createTask('Playground new task', 'open');
    expect(created.title).toBe('Playground new task');

    await waitFor(() => controller.getViewState().summary.data?.total === 7);
    expect(controller.getViewState().openTasks.items.some((t) => t.id === created.id)).toBe(true);

    controller.selectTask(created.id);
    await waitFor(() => controller.getViewState().selectedTask.task?.id === created.id);

    await controller.editTask(created.id, { title: 'Playground edited task', status: 'done' });
    await waitFor(
      () =>
        controller.getViewState().selectedTask.task?.title === 'Playground edited task' &&
        controller.getViewState().doneTasks.items.some((t) => t.id === created.id),
    );

    await controller.loadNextPage();
    expect(controller.getViewState().feed.pageCount).toBe(2);
    expect(controller.getViewState().feed.items.length).toBe(4);

    await controller.deleteTask(created.id);
    await waitFor(() => controller.getViewState().summary.data?.total === 6);

    controller.dispose();
  });

  it('toggles polling on and off cleanly', async () => {
    const client = createSpikeClient();
    const controller = createPlaygroundController({
      client,
      store,
      realtime,
      tracker,
      pollIntervalMs: 40,
    });

    await waitFor(() => controller.getViewState().summary.status === 'success');
    expect(controller.getViewState().pollingActive).toBe(false);

    controller.togglePolling();
    expect(controller.getViewState().pollingActive).toBe(true);

    await waitFor(() =>
      controller.getViewState().inspector.entries.some((e) => e.polling === true),
    );
    await waitFor(() =>
      controller.getViewState().timeline.some((event) => event.type === 'poll:tick'),
    );

    controller.togglePolling();
    expect(controller.getViewState().pollingActive).toBe(false);
    expect(controller.getViewState().inspector.entries.some((e) => e.polling === true)).toBe(
      false,
    );

    controller.dispose();
  });

  it('handles single SSE invalidation, 10-event SSE burst coalescing, and WebSocket direct cache writes', async () => {
    const client = createSpikeClient();
    const controller = createPlaygroundController({
      client,
      store,
      realtime,
      tracker,
      sseCoalesceMs: 40,
    });

    await waitFor(() => {
      const s = controller.getViewState();
      return (
        s.allTasks.status === 'success' &&
        s.selectedTask.status === 'success' &&
        s.sseConnected &&
        s.wsConnected
      );
    });

    // WebSocket direct cache write updates task-1 with ZERO HTTP GET refetches
    tracker.clear();
    const pushed = controller.pushWsTaskUpdate('task-1', 'WS direct push title');
    expect(pushed?.title).toBe('WS direct push title');

    await waitFor(
      () => controller.getViewState().selectedTask.task?.title === 'WS direct push title',
    );
    expect(tracker.getEntries().filter((r) => r.method === 'GET')).toHaveLength(0);

    // 10-event SSE burst coalesces into a single refetch wave
    tracker.clear();
    client.clearTimeline();
    store.update('task-1', { title: 'SSE burst refreshed' });
    await controller.emitSseBurst(['task:task-1'], 10, 2);

    await waitFor(
      () => controller.getViewState().selectedTask.task?.title === 'SSE burst refreshed',
    );
    const detailGets = tracker
      .getEntries()
      .filter((r) => r.method === 'GET' && r.url.endsWith('/api/tasks/task-1'));
    expect(detailGets).toHaveLength(1);
    expect(
      controller.getViewState().timeline.some((e) => e.type === 'invalidate:coalesce'),
    ).toBe(true);

    // Single SSE invalidation
    tracker.clear();
    store.update('task-1', { title: 'SSE single refreshed' });
    controller.emitSseSingle(['task:task-1']);
    await waitFor(
      () => controller.getViewState().selectedTask.task?.title === 'SSE single refreshed',
    );

    controller.dispose();
  });

  it('runs a failing optimistic mutation overlapping an SSE invalidation and settles on latest server truth, and resets the store', async () => {
    const client = createSpikeClient();
    const controller = createPlaygroundController({
      client,
      store,
      realtime,
      tracker,
      sseCoalesceMs: 20,
    });

    await waitFor(
      () => {
        const s = controller.getViewState();
        return s.selectedTask.status === 'success' && s.sseConnected;
      },
      3000,
      'initial load + sse',
    );

    await controller.triggerOptimisticFailureRace('task-1');

    await waitFor(
      () => {
        const title = controller.getViewState().selectedTask.task?.title ?? '';
        return title.includes('Server truth (SSE race)');
      },
      3000,
      `server truth (got: ${controller.getViewState().selectedTask.task?.title})`,
    );

    const afterRace = controller.getViewState();
    expect(afterRace.selectedTask.task?.title).toContain('Server truth (SSE race)');
    expect(afterRace.selectedTask.task?.title).not.toContain('[Optimistic]');
    expect(afterRace.timeline.some((e) => e.type === 'optimistic:apply')).toBe(true);
    expect(afterRace.timeline.some((e) => e.type === 'optimistic:rollback')).toBe(true);

    // Reset mock store restores seed data
    await controller.resetStore();
    await waitFor(
      () =>
        controller.getViewState().selectedTask.task?.title ===
        'Design tag invalidation contract',
    );

    controller.dispose();
  });
});
