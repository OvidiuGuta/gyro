import type { QueryDefinition, Tag } from './define';
import { createSignal, type Signal, type SignalListener, type WritableSignal } from './signal';
import {
  createTimelineRecorder,
  formatTimeline,
  type TimelineEvent,
  type TimelineListener,
} from './timeline';

export { formatTimeline, type TimelineEvent, type TimelineEventType } from './timeline';

export type QueryStatus = 'idle' | 'loading' | 'success' | 'error';

export interface QueryHandle<TData> {
  readonly data: Signal<TData | undefined>;
  readonly error: Signal<unknown>;
  readonly status: Signal<QueryStatus>;
  readonly isLoading: Signal<boolean>;
  unsubscribe(): void;
}

export interface SpikeClient {
  query<TData>(def: QueryDefinition<void, TData>): QueryHandle<TData>;
  query<TArgs, TData>(def: QueryDefinition<TArgs, TData>, args: TArgs): QueryHandle<TData>;
  getTimeline(): readonly TimelineEvent[];
  clearTimeline(): void;
  onTimeline(listener: TimelineListener): () => void;
}

interface CacheEntry<TData = unknown> {
  readonly queryKey: string;
  readonly cacheKey: string;
  readonly tags: readonly Tag[];
  readonly data: WritableSignal<TData | undefined>;
  readonly error: WritableSignal<unknown>;
  readonly status: WritableSignal<QueryStatus>;
  readonly isLoading: WritableSignal<boolean>;
  readonly subscribers: Set<number>;
  inFlight: Promise<void> | null;
  abortController: AbortController | null;
}

function stableSerialize(value: unknown): string {
  if (value === undefined) {
    return 'undefined';
  }
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(stableSerialize).join(',')}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => a.localeCompare(b));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableSerialize(v)}`).join(',')}}`;
}

function buildCacheKey(queryKey: string, args: unknown): string {
  return args === undefined ? queryKey : `${queryKey}:${stableSerialize(args)}`;
}

function createScopedSignal<T>(
  source: Signal<T>,
  cleanups: Set<() => void>,
  isDisposed: () => boolean,
): Signal<T> {
  const view = (() => source()) as Signal<T>;
  view.subscribe = (listener: SignalListener<T>): (() => void) => {
    if (isDisposed()) {
      return () => {};
    }
    const unsub = source.subscribe(listener);
    cleanups.add(unsub);
    return () => {
      cleanups.delete(unsub);
      unsub();
    };
  };
  return view;
}

export function createSpikeClient(): SpikeClient {
  const cache = new Map<string, CacheEntry<unknown>>();
  const timeline = createTimelineRecorder();
  let nextSubscriberId = 0;

  function startFetch<TArgs, TData>(
    entry: CacheEntry<TData>,
    def: QueryDefinition<TArgs, TData>,
    args: TArgs,
  ): void {
    const controller = new AbortController();
    entry.abortController = controller;
    entry.status.set('loading');
    entry.isLoading.set(true);
    entry.error.set(undefined);

    timeline.record('fetch:start', entry.queryKey, entry.cacheKey);

    const request = def
      .fetch(args, { signal: controller.signal })
      .then(
        (result) => {
          if (controller.signal.aborted || entry.abortController !== controller) {
            return;
          }
          entry.inFlight = null;
          entry.abortController = null;
          entry.data.set(result);
          entry.error.set(undefined);
          entry.status.set('success');
          entry.isLoading.set(false);
          timeline.record('fetch:success', entry.queryKey, entry.cacheKey);
        },
        (err: unknown) => {
          if (controller.signal.aborted || entry.abortController !== controller) {
            return;
          }
          entry.inFlight = null;
          entry.abortController = null;
          entry.error.set(err);
          entry.status.set('error');
          entry.isLoading.set(false);
          const message = err instanceof Error ? err.message : String(err);
          timeline.record('fetch:error', entry.queryKey, entry.cacheKey, message);
        },
      );

    entry.inFlight = request;
  }

  function query<TArgs, TData>(
    def: QueryDefinition<TArgs, TData>,
    args?: TArgs,
  ): QueryHandle<TData> {
    const cacheKey = buildCacheKey(def.key, args);
    let entry = cache.get(cacheKey) as CacheEntry<TData> | undefined;

    if (!entry) {
      entry = {
        queryKey: def.key,
        cacheKey,
        tags: def.resolveTags(args as TArgs),
        data: createSignal<TData | undefined>(undefined),
        error: createSignal<unknown>(undefined),
        status: createSignal<QueryStatus>('idle'),
        isLoading: createSignal<boolean>(false),
        subscribers: new Set<number>(),
        inFlight: null,
        abortController: null,
      };
      cache.set(cacheKey, entry as CacheEntry<unknown>);
    }

    const subscriberId = ++nextSubscriberId;
    entry.subscribers.add(subscriberId);
    timeline.record('subscribe', entry.queryKey, entry.cacheKey, `sub#${subscriberId}`);

    if (entry.inFlight) {
      timeline.record('dedup:join', entry.queryKey, entry.cacheKey, `sub#${subscriberId}`);
    } else if (entry.status() === 'success') {
      timeline.record('cache:hit', entry.queryKey, entry.cacheKey, `sub#${subscriberId}`);
    } else {
      startFetch(entry, def, args as TArgs);
    }

    let disposed = false;
    const listenerCleanups = new Set<() => void>();
    const isDisposed = () => disposed;

    const handle: QueryHandle<TData> = {
      data: createScopedSignal(entry.data, listenerCleanups, isDisposed),
      error: createScopedSignal(entry.error, listenerCleanups, isDisposed),
      status: createScopedSignal(entry.status, listenerCleanups, isDisposed),
      isLoading: createScopedSignal(entry.isLoading, listenerCleanups, isDisposed),
      unsubscribe() {
        if (disposed) {
          return;
        }
        disposed = true;
        for (const cleanup of Array.from(listenerCleanups)) {
          cleanup();
        }
        listenerCleanups.clear();

        entry.subscribers.delete(subscriberId);
        timeline.record('unsubscribe', entry.queryKey, entry.cacheKey, `sub#${subscriberId}`);

        if (entry.subscribers.size === 0) {
          if (entry.abortController) {
            entry.abortController.abort();
            entry.abortController = null;
            entry.inFlight = null;
            if (entry.status() === 'loading') {
              entry.status.set('idle');
              entry.isLoading.set(false);
            }
          }
          timeline.record('entry:inactive', entry.queryKey, entry.cacheKey);
        }
      },
    };

    return handle;
  }

  return {
    query: query as SpikeClient['query'],
    getTimeline: () => timeline.getEvents(),
    clearTimeline: () => timeline.clear(),
    onTimeline: (listener) => timeline.subscribe(listener),
  };
}
