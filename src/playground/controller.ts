import { api, taskTags } from '../domain/api';
import type { WsTaskMessage } from '../domain/realtime';
import type {
  Task,
  TaskListResponse,
  TaskStatus,
  TaskSummary,
  UpdateTaskInput,
} from '../domain/task';
import type {
  ClientSnapshot,
  QueryHandle,
  QueryStatus,
  SpikeClient,
  TimelineEvent,
} from '../engine/client';
import { defineQuery } from '../engine/define';
import type { RequestLogEntry, TaskHandlerOptions } from '../mock/handlers';
import type { RealtimeMockHub } from '../mock/realtime';
import type { TaskStore } from '../mock/task-store';

export interface RequestTrackerOptions {
  readonly defaultDelayMs?: number;
}

export interface RequestTracker {
  readonly handlerOptions: TaskHandlerOptions;
  getEntries(): readonly RequestLogEntry[];
  getCountsByEndpoint(): Readonly<Record<string, number>>;
  clear(): void;
  reset(): void;
  setDelayMs(ms: number): void;
  failNextPatch(message?: string): void;
  subscribe(listener: () => void): () => void;
}

function normalizeEndpoint(entry: RequestLogEntry): string {
  try {
    const parsed = new URL(entry.url, 'http://localhost');
    return `${entry.method} ${parsed.pathname}${parsed.search}`;
  } catch {
    return `${entry.method} ${entry.url}`;
  }
}

export function createRequestTracker(options: RequestTrackerOptions = {}): RequestTracker {
  const defaultDelayMs = options.defaultDelayMs ?? 30;
  let currentDelayMs = defaultDelayMs;
  let nextPatchFailureMessage: string | null = null;
  const entries: RequestLogEntry[] = [];
  const listeners = new Set<() => void>();

  const notify = () => {
    for (const listener of Array.from(listeners)) {
      listener();
    }
  };

  const handlerOptions: TaskHandlerOptions = {
    delayMs: () => currentDelayMs,
    onRequest: (entry) => {
      entries.push(entry);
      notify();
    },
    shouldFail: (entry) => {
      if (entry.method === 'PATCH' && nextPatchFailureMessage !== null) {
        const message = nextPatchFailureMessage;
        nextPatchFailureMessage = null;
        return { status: 500, message };
      }
      return false;
    },
  };

  return {
    handlerOptions,
    getEntries: () => [...entries],
    getCountsByEndpoint() {
      const counts: Record<string, number> = {};
      for (const entry of entries) {
        const key = normalizeEndpoint(entry);
        counts[key] = (counts[key] ?? 0) + 1;
      }
      return counts;
    },
    clear() {
      entries.length = 0;
      notify();
    },
    reset() {
      entries.length = 0;
      currentDelayMs = defaultDelayMs;
      nextPatchFailureMessage = null;
      notify();
    },
    setDelayMs(ms: number) {
      currentDelayMs = ms;
    },
    failNextPatch(message = 'Simulated 500 failure') {
      nextPatchFailureMessage = message;
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export interface ListPanelState {
  readonly items: readonly Task[];
  readonly total: number;
  readonly status: QueryStatus;
  readonly isLoading: boolean;
}

export interface DetailPanelState {
  readonly selectedId: string;
  readonly task: Task | undefined;
  readonly status: QueryStatus;
  readonly isLoading: boolean;
}

export interface SummaryPanelState {
  readonly data: TaskSummary | undefined;
  readonly status: QueryStatus;
  readonly isLoading: boolean;
}

export interface FeedPanelState {
  readonly items: readonly Task[];
  readonly pageCount: number;
  readonly hasNextPage: boolean;
  readonly status: QueryStatus;
  readonly isLoading: boolean;
  readonly isFetchingNextPage: boolean;
}

export interface PlaygroundViewState {
  readonly allTasks: ListPanelState;
  readonly openTasks: ListPanelState;
  readonly doneTasks: ListPanelState;
  readonly selectedTask: DetailPanelState;
  readonly summary: SummaryPanelState;
  readonly feed: FeedPanelState;
  readonly pollingActive: boolean;
  readonly sseConnected: boolean;
  readonly wsConnected: boolean;
  readonly lastAction: string;
  readonly lastError: string | null;
  readonly requestTotal: number;
  readonly requestCountsByEndpoint: Readonly<Record<string, number>>;
  readonly inspector: ClientSnapshot;
  readonly timeline: readonly TimelineEvent[];
}

export interface PlaygroundControllerOptions {
  readonly client: SpikeClient;
  readonly store: TaskStore;
  readonly realtime: RealtimeMockHub;
  readonly tracker: RequestTracker;
  readonly pollIntervalMs?: number;
  readonly sseCoalesceMs?: number;
  readonly feedPageSize?: number;
  readonly initialSelectedId?: string;
}

export interface PlaygroundController {
  getViewState(): PlaygroundViewState;
  subscribe(listener: () => void): () => void;
  selectTask(id: string): void;
  createTask(title: string, status?: TaskStatus): Promise<Task>;
  editTask(id: string, patch: Omit<UpdateTaskInput, 'id'>): Promise<Task>;
  deleteTask(id: string): Promise<void>;
  togglePolling(): boolean;
  emitSseSingle(tags?: readonly string[]): void;
  emitSseBurst(tags?: readonly string[], count?: number, intervalMs?: number): Promise<void>;
  pushWsTaskUpdate(id?: string, nextTitle?: string): Task | undefined;
  triggerOptimisticFailureRace(id?: string): Promise<void>;
  loadNextPage(): Promise<void>;
  resetStore(): Promise<void>;
  clearTimeline(): void;
  clearRequests(): void;
  dispose(): void;
}

function patchTaskInResponse(
  prev: TaskListResponse | undefined,
  task: Task,
  filterStatus?: TaskStatus,
): TaskListResponse | undefined {
  if (!prev) {
    return undefined;
  }
  const exists = prev.items.some((item) => item.id === task.id);
  const matchesFilter = !filterStatus || task.status === filterStatus;

  if (!exists && !matchesFilter) {
    return prev;
  }

  let items: Task[];
  if (exists && matchesFilter) {
    items = prev.items.map((item) => (item.id === task.id ? task : item));
  } else if (exists && !matchesFilter) {
    items = prev.items.filter((item) => item.id !== task.id);
  } else {
    items = [...prev.items, task];
  }

  return {
    ...prev,
    items,
    total: items.length,
  };
}

export function createPlaygroundController(
  options: PlaygroundControllerOptions,
): PlaygroundController {
  const {
    client,
    store,
    realtime,
    tracker,
    pollIntervalMs = 2500,
    sseCoalesceMs = 60,
    feedPageSize = 2,
    initialSelectedId = 'task-1',
  } = options;

  let selectedTaskId = initialSelectedId;
  let lastAction = 'Playground initialized';
  let lastError: string | null = null;
  let disposed = false;
  let wsPushCounter = 0;

  const listeners = new Set<() => void>();
  const cleanups: Array<() => void> = [];

  const notify = () => {
    if (disposed) {
      return;
    }
    for (const listener of Array.from(listeners)) {
      listener();
    }
  };

  const watchSignal = <T>(signal: { subscribe(fn: (v: T) => void): () => void }): void => {
    cleanups.push(signal.subscribe(() => notify()));
  };

  const allListHandle = client.query(api.tasks.list, {});
  const openListHandle = client.query(api.tasks.listFiltered, { status: 'open' });
  const doneListHandle = client.query(api.tasks.listFiltered, { status: 'done' });
  const summaryHandle = client.query(api.tasks.summary);
  const feedHandle = client.paginatedQuery(api.tasks.feed, { limit: feedPageSize });

  const pollingSummaryQuery = defineQuery({
    key: 'tasks.summary.polling',
    tags: () => [taskTags.summary()],
    pollIntervalMs,
    fetch: api.tasks.summary.fetch,
  });
  let pollingHandle: QueryHandle<TaskSummary> | null = null;

  let detailHandle: QueryHandle<Task> | null = null;
  let detailSignalCleanups: Array<() => void> = [];

  function subscribeDetail(id: string): void {
    for (const cleanup of detailSignalCleanups) {
      cleanup();
    }
    detailSignalCleanups = [];
    detailHandle?.unsubscribe();

    selectedTaskId = id;
    const handle = client.query(api.tasks.byId, { id });
    detailHandle = handle;
    detailSignalCleanups.push(
      handle.data.subscribe(() => notify()),
      handle.status.subscribe(() => notify()),
      handle.isLoading.subscribe(() => notify()),
    );
    notify();
  }

  subscribeDetail(initialSelectedId);

  watchSignal(allListHandle.data);
  watchSignal(allListHandle.status);
  watchSignal(allListHandle.isLoading);
  watchSignal(openListHandle.data);
  watchSignal(openListHandle.status);
  watchSignal(openListHandle.isLoading);
  watchSignal(doneListHandle.data);
  watchSignal(doneListHandle.status);
  watchSignal(doneListHandle.isLoading);
  watchSignal(summaryHandle.data);
  watchSignal(summaryHandle.status);
  watchSignal(summaryHandle.isLoading);
  watchSignal(feedHandle.items);
  watchSignal(feedHandle.pageCount);
  watchSignal(feedHandle.hasNextPage);
  watchSignal(feedHandle.status);
  watchSignal(feedHandle.isLoading);
  watchSignal(feedHandle.isFetchingNextPage);

  const sseChannel = client.connectSse({
    url: '/api/events',
    coalesceMs: sseCoalesceMs,
  });
  watchSignal(sseChannel.isConnected);

  const wsChannel = client.connectWebSocket<WsTaskMessage>({
    url: '/ws/updates',
    onMessage: (message) => {
      if (message.type === 'taskUpdated') {
        client.setQueryData(api.tasks.byId, { id: message.task.id }, message.task);
        client.setQueryData(api.tasks.list, {}, (prev) => patchTaskInResponse(prev, message.task));
        client.setQueryData(api.tasks.listFiltered, { status: 'open' }, (prev) =>
          patchTaskInResponse(prev, message.task, 'open'),
        );
        client.setQueryData(api.tasks.listFiltered, { status: 'done' }, (prev) =>
          patchTaskInResponse(prev, message.task, 'done'),
        );
        lastAction = `WS direct cache write for ${message.task.id} (0 HTTP refetches)`;
        notify();
        return;
      }

      if (message.type === 'taskCreated' || message.type === 'taskDeleted') {
        void client.invalidate(
          [
            taskTags.all(),
            taskTags.byStatus('open'),
            taskTags.byStatus('done'),
            taskTags.summary(),
          ],
          { source: 'ws' },
        );
      }
    },
  });
  watchSignal(wsChannel.isConnected);

  cleanups.push(client.onTimeline(() => notify()));
  cleanups.push(tracker.subscribe(() => notify()));

  function getViewState(): PlaygroundViewState {
    const allData = allListHandle.data();
    const openData = openListHandle.data();
    const doneData = doneListHandle.data();
    const entries = tracker.getEntries();

    return {
      allTasks: {
        items: allData?.items ?? [],
        total: allData?.total ?? 0,
        status: allListHandle.status(),
        isLoading: allListHandle.isLoading(),
      },
      openTasks: {
        items: openData?.items ?? [],
        total: openData?.total ?? 0,
        status: openListHandle.status(),
        isLoading: openListHandle.isLoading(),
      },
      doneTasks: {
        items: doneData?.items ?? [],
        total: doneData?.total ?? 0,
        status: doneListHandle.status(),
        isLoading: doneListHandle.isLoading(),
      },
      selectedTask: {
        selectedId: selectedTaskId,
        task: detailHandle?.data(),
        status: detailHandle?.status() ?? 'idle',
        isLoading: detailHandle?.isLoading() ?? false,
      },
      summary: {
        data: summaryHandle.data(),
        status: summaryHandle.status(),
        isLoading: summaryHandle.isLoading(),
      },
      feed: {
        items: feedHandle.items(),
        pageCount: feedHandle.pageCount(),
        hasNextPage: feedHandle.hasNextPage(),
        status: feedHandle.status(),
        isLoading: feedHandle.isLoading(),
        isFetchingNextPage: feedHandle.isFetchingNextPage(),
      },
      pollingActive: pollingHandle !== null,
      sseConnected: sseChannel.isConnected(),
      wsConnected: wsChannel.isConnected(),
      lastAction,
      lastError,
      requestTotal: entries.length,
      requestCountsByEndpoint: tracker.getCountsByEndpoint(),
      inspector: client.inspect(),
      timeline: client.getTimeline(),
    };
  }

  return {
    getViewState,

    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    selectTask(id: string) {
      if (id === selectedTaskId) {
        return;
      }
      lastAction = `Selected ${id}`;
      lastError = null;
      subscribeDetail(id);
    },

    async createTask(title: string, status: TaskStatus = 'open') {
      const trimmed = title.trim();
      if (!trimmed) {
        throw new Error('Task title is required');
      }
      lastError = null;
      try {
        const created = await client.mutate(api.tasks.create, { title: trimmed, status });
        lastAction = `Created ${created.id} (${created.status})`;
        notify();
        return created;
      } catch (err: unknown) {
        lastError = err instanceof Error ? err.message : String(err);
        notify();
        throw err;
      }
    },

    async editTask(id: string, patch: Omit<UpdateTaskInput, 'id'>) {
      lastError = null;
      try {
        const updated = await client.mutate(api.tasks.update, { id, ...patch });
        lastAction = `Updated ${id} -> "${updated.title}" (${updated.status})`;
        notify();
        return updated;
      } catch (err: unknown) {
        lastError = err instanceof Error ? err.message : String(err);
        notify();
        throw err;
      }
    },

    async deleteTask(id: string) {
      lastError = null;
      try {
        await client.mutate(api.tasks.remove, { id });
        lastAction = `Deleted ${id}`;
        if (selectedTaskId === id) {
          const fallback = store.list().items[0]?.id ?? 'task-1';
          subscribeDetail(fallback);
        } else {
          notify();
        }
      } catch (err: unknown) {
        lastError = err instanceof Error ? err.message : String(err);
        notify();
        throw err;
      }
    },

    togglePolling() {
      lastError = null;
      if (pollingHandle) {
        pollingHandle.unsubscribe();
        pollingHandle = null;
        lastAction = 'Polling stopped';
      } else {
        pollingHandle = client.query(pollingSummaryQuery);
        lastAction = `Polling started (${pollIntervalMs}ms)`;
      }
      notify();
      return pollingHandle !== null;
    },

    emitSseSingle(tags?: readonly string[]) {
      lastError = null;
      const targetTags = tags ?? [taskTags.byId(selectedTaskId), taskTags.byStatus('open')];
      realtime.emitSseInvalidate(targetTags);
      lastAction = `Emitted SSE invalidation [${targetTags.join(', ')}]`;
      notify();
    },

    async emitSseBurst(tags?: readonly string[], count = 10, intervalMs = 5) {
      lastError = null;
      const targetTags = tags ?? [taskTags.all(), taskTags.summary()];
      lastAction = `Emitting ${count}× SSE burst [${targetTags.join(', ')}]`;
      notify();
      await realtime.emitSseBurst(targetTags, count, intervalMs);
      lastAction = `Emitted ${count}× SSE burst [${targetTags.join(', ')}]`;
      notify();
    },

    pushWsTaskUpdate(id?: string, nextTitle?: string) {
      lastError = null;
      const targetId = id ?? selectedTaskId;
      const existing = store.getById(targetId);
      if (!existing) {
        lastError = `Task ${targetId} not found in mock store`;
        notify();
        return undefined;
      }
      wsPushCounter += 1;
      const updated = store.update(targetId, {
        title: nextTitle ?? `${existing.title.replace(/\s*\[WS #\d+\]$/, '')} [WS #${wsPushCounter}]`,
      });
      if (!updated) {
        return undefined;
      }
      realtime.emitWsMessage({ type: 'taskUpdated', task: updated });
      lastAction = `Pushed WS update for ${targetId}`;
      notify();
      return updated;
    },

    async triggerOptimisticFailureRace(id?: string) {
      const targetId = id ?? selectedTaskId;
      const existing = store.getById(targetId);
      if (!existing) {
        lastError = `Task ${targetId} not found`;
        notify();
        return;
      }

      lastError = null;
      lastAction = `Running failing optimistic mutation + overlapping SSE race on ${targetId}...`;
      notify();

      tracker.setDelayMs(120);
      tracker.failNextPatch('Simulated 500 during optimistic race');

      const mutationPromise = client
        .mutate(api.tasks.updateOptimistic, {
          id: targetId,
          title: `[Optimistic] Will fail on ${targetId}`,
        })
        .catch((err: unknown) => {
          lastError = err instanceof Error ? err.message : String(err);
        });

      await new Promise((resolve) => setTimeout(resolve, 25));

      const serverTruth = store.update(targetId, {
        title: `Server truth (SSE race) v${existing.version + 1}`,
      });
      if (serverTruth) {
        realtime.emitSseInvalidate([
          taskTags.byId(targetId),
          taskTags.byStatus(serverTruth.status),
        ]);
      }

      await mutationPromise;
      tracker.setDelayMs(30);
      lastAction = `Optimistic mutation rolled back; settled on server truth for ${targetId}`;
      notify();
    },

    async loadNextPage() {
      lastError = null;
      await feedHandle.loadNextPage();
      lastAction = `Loaded page ${feedHandle.pageCount()} of paginated feed`;
      notify();
    },

    async resetStore() {
      lastError = null;
      store.reset();
      tracker.reset();
      client.clearTimeline();
      subscribeDetail('task-1');
      await client.invalidate(
        [
          taskTags.all(),
          taskTags.byStatus('open'),
          taskTags.byStatus('done'),
          taskTags.summary(),
          taskTags.byId('task-1'),
        ],
        { source: 'reset' },
      );
      lastAction = 'Mock store, request log, and timeline reset';
      notify();
    },

    clearTimeline() {
      client.clearTimeline();
      lastAction = 'Timeline cleared';
      notify();
    },

    clearRequests() {
      tracker.clear();
      lastAction = 'Request counter cleared';
      notify();
    },

    dispose() {
      if (disposed) {
        return;
      }
      disposed = true;
      for (const cleanup of detailSignalCleanups) {
        cleanup();
      }
      detailSignalCleanups = [];
      for (const cleanup of cleanups) {
        cleanup();
      }
      cleanups.length = 0;
      detailHandle?.unsubscribe();
      pollingHandle?.unsubscribe();
      allListHandle.unsubscribe();
      openListHandle.unsubscribe();
      doneListHandle.unsubscribe();
      summaryHandle.unsubscribe();
      feedHandle.unsubscribe();
      sseChannel.disconnect();
      wsChannel.disconnect();
      listeners.clear();
    },
  };
}
