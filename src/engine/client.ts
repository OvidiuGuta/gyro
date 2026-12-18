import type { MutationDefinition, QueryDefinition, QueryFetchContext, Tag } from './define';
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
  mutate<TResult>(def: MutationDefinition<void, TResult>): Promise<TResult>;
  mutate<TArgs, TResult>(def: MutationDefinition<TArgs, TResult>, args: TArgs): Promise<TResult>;
  invalidate(tags: Tag | readonly Tag[]): Promise<void>;
  getTimeline(): readonly TimelineEvent[];
  clearTimeline(): void;
  onTimeline(listener: TimelineListener): () => void;
}

type FetchReason = 'invalidate' | 'poll' | 'stale';

interface CacheEntry<TData = unknown> {
  readonly queryKey: string;
  readonly cacheKey: string;
  readonly tags: readonly Tag[];
  readonly pollIntervalMs?: number;
  readonly fetch: (ctx: QueryFetchContext) => Promise<TData>;
  readonly data: WritableSignal<TData | undefined>;
  readonly error: WritableSignal<unknown>;
  readonly status: WritableSignal<QueryStatus>;
  readonly isLoading: WritableSignal<boolean>;
  readonly subscribers: Set<number>;
  stale: boolean;
  pendingRefetch: boolean;
  inFlight: Promise<void> | null;
  abortController: AbortController | null;
  pollTimer: ReturnType<typeof setInterval> | null;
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
  const tagIndex = new Map<Tag, Set<string>>();
  const timeline = createTimelineRecorder();
  let nextSubscriberId = 0;

  function indexEntryTags(entry: CacheEntry<unknown>): void {
    for (const tag of entry.tags) {
      let keys = tagIndex.get(tag);
      if (!keys) {
        keys = new Set<string>();
        tagIndex.set(tag, keys);
      }
      keys.add(entry.cacheKey);
    }
  }

  function flushPendingRefetch<TData>(entry: CacheEntry<TData>): void {
    if (!entry.pendingRefetch) {
      return;
    }
    entry.pendingRefetch = false;
    if (entry.subscribers.size > 0) {
      void startFetch(entry, 'invalidate');
    } else {
      entry.stale = true;
    }
  }

  function startFetch<TData>(entry: CacheEntry<TData>, reason?: FetchReason): Promise<void> {
    const controller = new AbortController();
    entry.abortController = controller;
    entry.stale = false;
    entry.pendingRefetch = false;
    entry.status.set('loading');
    entry.isLoading.set(true);
    entry.error.set(undefined);

    timeline.record('fetch:start', entry.queryKey, entry.cacheKey, reason);

    const request = entry
      .fetch({ signal: controller.signal })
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
          flushPendingRefetch(entry);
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
          flushPendingRefetch(entry);
        },
      );

    entry.inFlight = request;
    return request;
  }

  function waitForEntrySettlement(
    entry: CacheEntry<unknown>,
    initial: Promise<void>,
  ): Promise<void> {
    return initial.then(() =>
      entry.inFlight ? waitForEntrySettlement(entry, entry.inFlight) : undefined,
    );
  }

  function invalidateEntry(
    entry: CacheEntry<unknown>,
    reason: 'invalidate' | 'poll',
  ): Promise<void> | null {
    if (entry.subscribers.size === 0) {
      entry.stale = true;
      timeline.record('cache:stale', entry.queryKey, entry.cacheKey, reason);
      return null;
    }

    if (entry.inFlight) {
      if (reason === 'poll') {
        timeline.record('poll:coalesce', entry.queryKey, entry.cacheKey);
        return entry.inFlight;
      }
      entry.pendingRefetch = true;
      return waitForEntrySettlement(entry, entry.inFlight);
    }

    return startFetch(entry, reason);
  }

  function stopPolling(entry: CacheEntry<unknown>): void {
    if (entry.pollTimer !== null) {
      clearInterval(entry.pollTimer);
      entry.pollTimer = null;
    }
  }

  function startPolling(entry: CacheEntry<unknown>): void {
    if (!entry.pollIntervalMs || entry.pollIntervalMs <= 0 || entry.pollTimer !== null) {
      return;
    }
    entry.pollTimer = setInterval(() => {
      if (entry.subscribers.size === 0) {
        stopPolling(entry);
        return;
      }
      timeline.record('poll:tick', entry.queryKey, entry.cacheKey);
      void invalidateEntry(entry, 'poll');
    }, entry.pollIntervalMs);
  }

  async function invalidateInternal(
    tagsInput: Tag | readonly Tag[],
    source?: string,
  ): Promise<void> {
    const rawTags = Array.isArray(tagsInput) ? tagsInput : [tagsInput];
    const uniqueTags = Array.from(new Set(rawTags));
    if (uniqueTags.length === 0) {
      return;
    }

    timeline.record(
      'invalidate',
      source ?? 'invalidate',
      uniqueTags.join(','),
      uniqueTags.join(', '),
    );

    const matchedKeys = new Set<string>();
    for (const tag of uniqueTags) {
      const keys = tagIndex.get(tag);
      if (!keys) {
        continue;
      }
      for (const cacheKey of keys) {
        matchedKeys.add(cacheKey);
      }
    }

    const refetches: Promise<void>[] = [];
    for (const cacheKey of matchedKeys) {
      const entry = cache.get(cacheKey);
      if (!entry) {
        continue;
      }
      const pending = invalidateEntry(entry, 'invalidate');
      if (pending) {
        refetches.push(pending);
      }
    }

    if (refetches.length > 0) {
      await Promise.all(refetches);
    }
  }

  function invalidate(tags: Tag | readonly Tag[]): Promise<void> {
    return invalidateInternal(tags);
  }

  async function mutate<TArgs, TResult>(
    def: MutationDefinition<TArgs, TResult>,
    args?: TArgs,
  ): Promise<TResult> {
    timeline.record('mutation:start', def.key, def.key);
    try {
      const result = await def.mutate(args as TArgs);
      timeline.record('mutation:success', def.key, def.key);
      const tags = def.resolveInvalidates(args as TArgs, result);
      if (tags.length > 0) {
        await invalidateInternal(tags, def.key);
      }
      return result;
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      timeline.record('mutation:error', def.key, def.key, message);
      throw err;
    }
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
        pollIntervalMs: def.pollIntervalMs,
        fetch: (ctx) => def.fetch(args as TArgs, ctx),
        data: createSignal<TData | undefined>(undefined),
        error: createSignal<unknown>(undefined),
        status: createSignal<QueryStatus>('idle'),
        isLoading: createSignal<boolean>(false),
        subscribers: new Set<number>(),
        stale: false,
        pendingRefetch: false,
        inFlight: null,
        abortController: null,
        pollTimer: null,
      };
      cache.set(cacheKey, entry as CacheEntry<unknown>);
      indexEntryTags(entry as CacheEntry<unknown>);
    }

    const subscriberId = ++nextSubscriberId;
    entry.subscribers.add(subscriberId);
    timeline.record('subscribe', entry.queryKey, entry.cacheKey, `sub#${subscriberId}`);

    if (entry.inFlight) {
      timeline.record('dedup:join', entry.queryKey, entry.cacheKey, `sub#${subscriberId}`);
    } else if (entry.status() === 'success' && !entry.stale) {
      timeline.record('cache:hit', entry.queryKey, entry.cacheKey, `sub#${subscriberId}`);
    } else {
      void startFetch(entry, entry.stale ? 'stale' : undefined);
    }

    startPolling(entry as CacheEntry<unknown>);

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
          stopPolling(entry as CacheEntry<unknown>);
          if (entry.pendingRefetch) {
            entry.pendingRefetch = false;
            entry.stale = true;
          }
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
    mutate: mutate as SpikeClient['mutate'],
    invalidate,
    getTimeline: () => timeline.getEvents(),
    clearTimeline: () => timeline.clear(),
    onTimeline: (listener) => timeline.subscribe(listener),
  };
}
