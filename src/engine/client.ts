import type {
  MutationDefinition,
  OptimisticStore,
  PaginatedFetchContext,
  PaginatedQueryDefinition,
  QueryDataUpdater,
  QueryDefinition,
  QueryFetchContext,
  Tag,
} from './define';
import {
  createSseChannel,
  createWebSocketChannel,
  type RealtimeChannelHandle,
  type SseChannelOptions,
  type WebSocketChannelOptions,
} from './realtime';
import { createSignal, type Signal, type SignalListener, type WritableSignal } from './signal';
import {
  createTimelineRecorder,
  formatTimeline,
  type TimelineEvent,
  type TimelineListener,
} from './timeline';

export { formatTimeline, type TimelineEvent, type TimelineEventType } from './timeline';
export type { OptimisticStore, QueryDataUpdater } from './define';
export type {
  RealtimeChannelHandle,
  SseChannelOptions,
  WebSocketChannelOptions,
} from './realtime';

export type QueryStatus = 'idle' | 'loading' | 'success' | 'error';

export interface QueryHandle<TData> {
  readonly data: Signal<TData | undefined>;
  readonly error: Signal<unknown>;
  readonly status: Signal<QueryStatus>;
  readonly isLoading: Signal<boolean>;
  unsubscribe(): void;
}

export interface PaginatedQueryHandle<TItem, TPage = unknown> {
  readonly items: Signal<readonly TItem[]>;
  readonly pages: Signal<readonly TPage[]>;
  readonly pageCount: Signal<number>;
  readonly hasNextPage: Signal<boolean>;
  readonly error: Signal<unknown>;
  readonly status: Signal<QueryStatus>;
  readonly isLoading: Signal<boolean>;
  readonly isFetchingNextPage: Signal<boolean>;
  loadNextPage(): Promise<void>;
  unsubscribe(): void;
}

export interface InvalidateOptions {
  readonly coalesceMs?: number;
  readonly source?: string;
}

export interface SpikeClientOptions {
  readonly invalidateCoalesceMs?: number;
}

export interface CacheEntrySnapshot {
  readonly kind: 'query' | 'paginated';
  readonly queryKey: string;
  readonly cacheKey: string;
  readonly tags: readonly string[];
  readonly subscriberCount: number;
  readonly status: QueryStatus;
  readonly stale: boolean;
  readonly inFlight: boolean;
  readonly polling: boolean;
  readonly optimisticLayerCount: number;
  readonly pageCount?: number;
  readonly itemCount?: number;
}

export interface ClientSnapshot {
  readonly entries: readonly CacheEntrySnapshot[];
  readonly tagIndex: Readonly<Record<string, readonly string[]>>;
}

export interface SpikeClient {
  query<TData>(def: QueryDefinition<void, TData>): QueryHandle<TData>;
  query<TArgs, TData>(def: QueryDefinition<TArgs, TData>, args: TArgs): QueryHandle<TData>;
  paginatedQuery<TItem, TCursor = string, TPage = unknown>(
    def: PaginatedQueryDefinition<void, TItem, TCursor, TPage>,
  ): PaginatedQueryHandle<TItem, TPage>;
  paginatedQuery<TArgs, TItem, TCursor = string, TPage = unknown>(
    def: PaginatedQueryDefinition<TArgs, TItem, TCursor, TPage>,
    args: TArgs,
  ): PaginatedQueryHandle<TItem, TPage>;
  mutate<TResult, TContext = unknown>(
    def: MutationDefinition<void, TResult, TContext>,
  ): Promise<TResult>;
  mutate<TArgs, TResult, TContext = unknown>(
    def: MutationDefinition<TArgs, TResult, TContext>,
    args: TArgs,
  ): Promise<TResult>;
  invalidate(tags: Tag | readonly Tag[], options?: InvalidateOptions): Promise<void>;
  getQueryData<TData>(def: QueryDefinition<void, TData>): TData | undefined;
  getQueryData<TArgs, TData>(def: QueryDefinition<TArgs, TData>, args: TArgs): TData | undefined;
  setQueryData<TData>(def: QueryDefinition<void, TData>, updater: QueryDataUpdater<TData>): void;
  setQueryData<TArgs, TData>(
    def: QueryDefinition<TArgs, TData>,
    args: TArgs,
    updater: QueryDataUpdater<TData>,
  ): void;
  connectSse(options?: SseChannelOptions): RealtimeChannelHandle;
  connectWebSocket<TMessage = unknown>(
    options: WebSocketChannelOptions<TMessage>,
  ): RealtimeChannelHandle;
  getTimeline(): readonly TimelineEvent[];
  clearTimeline(): void;
  onTimeline(listener: TimelineListener): () => void;
  inspect(): ClientSnapshot;
}

type FetchReason = 'invalidate' | 'poll' | 'stale';

interface OptimisticLayer<TData = unknown> {
  readonly mutationId: number;
  readonly mutationKey: string;
  readonly baseServerVersion: number;
  status: 'pending' | 'committed';
  committedAfterFetchSeq: number;
  readonly apply: (prev: TData | undefined) => TData | undefined;
}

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
  serverData: TData | undefined;
  serverStatus: QueryStatus;
  serverVersion: number;
  fetchSeq: number;
  optimisticLayers: OptimisticLayer<TData>[];
  pendingReconcileMutationKey: string | null;
  stale: boolean;
  pendingRefetch: boolean;
  inFlight: Promise<void> | null;
  abortController: AbortController | null;
  pollTimer: ReturnType<typeof setInterval> | null;
}

interface PaginatedCacheEntry<TItem = unknown, TCursor = unknown, TPage = unknown> {
  readonly queryKey: string;
  readonly cacheKey: string;
  readonly tags: readonly Tag[];
  readonly initialCursor: TCursor | undefined;
  readonly fetchPage: (ctx: PaginatedFetchContext<TCursor>) => Promise<TPage>;
  readonly getItems: (page: TPage) => readonly TItem[];
  readonly getNextCursor: (page: TPage) => TCursor | null | undefined;
  readonly getItemId?: (item: TItem) => string;
  readonly items: WritableSignal<readonly TItem[]>;
  readonly pages: WritableSignal<readonly TPage[]>;
  readonly pageCount: WritableSignal<number>;
  readonly hasNextPage: WritableSignal<boolean>;
  readonly error: WritableSignal<unknown>;
  readonly status: WritableSignal<QueryStatus>;
  readonly isLoading: WritableSignal<boolean>;
  readonly isFetchingNextPage: WritableSignal<boolean>;
  readonly subscribers: Map<number, number>;
  loadedPages: TPage[];
  nextCursor: TCursor | null | undefined;
  stale: boolean;
  pendingRefetch: boolean;
  inFlight: Promise<void> | null;
  nextPageInFlight: Promise<void> | null;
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

export function createSpikeClient(options: SpikeClientOptions = {}): SpikeClient {
  const cache = new Map<string, CacheEntry<unknown>>();
  const paginatedCache = new Map<string, PaginatedCacheEntry<unknown, unknown, unknown>>();
  const tagIndex = new Map<Tag, Set<string>>();
  const timeline = createTimelineRecorder();
  const defaultCoalesceMs = options.invalidateCoalesceMs ?? 0;
  let nextSubscriberId = 0;
  let nextMutationId = 0;

  let coalesceTags = new Set<Tag>();
  let coalesceEventCount = 0;
  let coalesceSource = 'invalidate';
  let coalesceTimer: ReturnType<typeof setTimeout> | null = null;
  let coalesceWaiters: Array<{ resolve: () => void; reject: (err: unknown) => void }> = [];

  function computeEffectiveData<TData>(entry: CacheEntry<TData>): TData | undefined {
    let current = entry.serverData;
    for (const layer of entry.optimisticLayers) {
      const next = layer.apply(current);
      if (next !== undefined) {
        current = next;
      }
    }
    return current;
  }

  function indexEntryTags(entry: { readonly cacheKey: string; readonly tags: readonly Tag[] }): void {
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
    const fetchId = ++entry.fetchSeq;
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
          entry.serverData = result;
          entry.serverStatus = 'success';
          entry.serverVersion += 1;

          const reconciledKeys: string[] = [];
          if (entry.optimisticLayers.length > 0) {
            entry.optimisticLayers = entry.optimisticLayers.filter((layer) => {
              if (layer.status === 'committed' && fetchId > layer.committedAfterFetchSeq) {
                reconciledKeys.push(layer.mutationKey);
                return false;
              }
              return true;
            });
          }

          entry.data.set(computeEffectiveData(entry));
          entry.error.set(undefined);
          entry.status.set('success');
          entry.isLoading.set(false);
          timeline.record('fetch:success', entry.queryKey, entry.cacheKey);

          for (const key of reconciledKeys) {
            timeline.record('optimistic:reconcile', key, entry.cacheKey, 'after-fetch');
          }
          if (entry.pendingReconcileMutationKey !== null) {
            const key = entry.pendingReconcileMutationKey;
            entry.pendingReconcileMutationKey = null;
            timeline.record('optimistic:reconcile', key, entry.cacheKey, 'after-concurrent-fetch');
          }

          flushPendingRefetch(entry);
        },
        (err: unknown) => {
          if (controller.signal.aborted || entry.abortController !== controller) {
            return;
          }
          entry.inFlight = null;
          entry.abortController = null;
          entry.serverStatus = 'error';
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
      timeline.record('invalidate:coalesce', entry.queryKey, entry.cacheKey, 'trailing-refetch');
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
      if (entry) {
        const pending = invalidateEntry(entry, 'invalidate');
        if (pending) {
          refetches.push(pending);
        }
        continue;
      }
      const pEntry = paginatedCache.get(cacheKey);
      if (pEntry) {
        const pending = invalidatePaginatedEntry(pEntry, 'invalidate');
        if (pending) {
          refetches.push(pending);
        }
      }
    }

    if (refetches.length > 0) {
      await Promise.all(refetches);
    }
  }

  function flushCoalescedInvalidations(): void {
    const tags = Array.from(coalesceTags);
    const eventCount = coalesceEventCount;
    const source = coalesceSource;
    const waiters = coalesceWaiters;

    coalesceTags = new Set<Tag>();
    coalesceEventCount = 0;
    coalesceSource = 'invalidate';
    coalesceTimer = null;
    coalesceWaiters = [];

    if (eventCount > 1) {
      timeline.record(
        'invalidate:coalesce',
        source,
        tags.join(','),
        `${eventCount} events -> 1 flush`,
      );
    }

    invalidateInternal(tags, source).then(
      () => {
        for (const waiter of waiters) {
          waiter.resolve();
        }
      },
      (err: unknown) => {
        for (const waiter of waiters) {
          waiter.reject(err);
        }
      },
    );
  }

  function invalidate(tags: Tag | readonly Tag[], invOptions?: InvalidateOptions): Promise<void> {
    const rawTags = Array.isArray(tags) ? tags : [tags];
    if (rawTags.length === 0) {
      return Promise.resolve();
    }

    const effectiveCoalesceMs = invOptions?.coalesceMs ?? defaultCoalesceMs;
    const source = invOptions?.source ?? 'invalidate';

    if (effectiveCoalesceMs <= 0) {
      return invalidateInternal(rawTags, source);
    }

    for (const tag of rawTags) {
      coalesceTags.add(tag);
    }
    coalesceEventCount += 1;
    coalesceSource = source;

    const promise = new Promise<void>((resolve, reject) => {
      coalesceWaiters.push({ resolve, reject });
    });

    if (coalesceTimer === null) {
      coalesceTimer = setTimeout(flushCoalescedInvalidations, effectiveCoalesceMs);
    }

    return promise;
  }

  function getOrCreateEntry<TArgs, TData>(
    def: QueryDefinition<TArgs, TData>,
    args: TArgs,
  ): CacheEntry<TData> {
    const cacheKey = buildCacheKey(def.key, args);
    let entry = cache.get(cacheKey) as CacheEntry<TData> | undefined;

    if (!entry) {
      entry = {
        queryKey: def.key,
        cacheKey,
        tags: def.resolveTags(args),
        pollIntervalMs: def.pollIntervalMs,
        fetch: (ctx) => def.fetch(args, ctx),
        data: createSignal<TData | undefined>(undefined),
        error: createSignal<unknown>(undefined),
        status: createSignal<QueryStatus>('idle'),
        isLoading: createSignal<boolean>(false),
        subscribers: new Set<number>(),
        serverData: undefined,
        serverStatus: 'idle',
        serverVersion: 0,
        fetchSeq: 0,
        optimisticLayers: [],
        pendingReconcileMutationKey: null,
        stale: false,
        pendingRefetch: false,
        inFlight: null,
        abortController: null,
        pollTimer: null,
      };
      cache.set(cacheKey, entry as CacheEntry<unknown>);
      indexEntryTags(entry as CacheEntry<unknown>);
    }

    return entry;
  }

  function getQueryData<TArgs, TData>(
    def: QueryDefinition<TArgs, TData>,
    args?: TArgs,
  ): TData | undefined {
    const cacheKey = buildCacheKey(def.key, args);
    const existing = cache.get(cacheKey) as CacheEntry<TData> | undefined;
    return existing ? existing.data() : undefined;
  }

  function setQueryData<TArgs, TData>(
    def: QueryDefinition<TArgs, TData>,
    argsOrUpdater: TArgs | QueryDataUpdater<TData>,
    maybeUpdater?: QueryDataUpdater<TData>,
  ): void {
    const hasArgs = arguments.length >= 3;
    const args = (hasArgs ? argsOrUpdater : undefined) as TArgs;
    const updater = (hasArgs ? maybeUpdater : argsOrUpdater) as QueryDataUpdater<TData>;

    const cacheKey = buildCacheKey(def.key, args);
    const existing = cache.get(cacheKey) as CacheEntry<TData> | undefined;
    const prevValue = existing ? existing.serverData : undefined;
    const nextValue =
      typeof updater === 'function'
        ? (updater as (prev: TData | undefined) => TData | undefined)(prevValue)
        : updater;

    if (nextValue === undefined) {
      return;
    }

    const entry = existing ?? getOrCreateEntry(def, args);
    entry.serverData = nextValue;
    entry.serverStatus = 'success';
    entry.serverVersion += 1;
    entry.data.set(computeEffectiveData(entry));
    entry.error.set(undefined);
    entry.status.set('success');
    entry.isLoading.set(false);
    entry.stale = false;
    timeline.record('cache:write', entry.queryKey, entry.cacheKey);
  }

  async function mutate<TArgs, TResult, TContext>(
    def: MutationDefinition<TArgs, TResult, TContext>,
    args?: TArgs,
  ): Promise<TResult> {
    const mutationId = ++nextMutationId;
    const touchedEntries = new Map<
      string,
      { entry: CacheEntry<unknown>; baseServerVersion: number }
    >();

    timeline.record('mutation:start', def.key, def.key);

    let optimisticContext = undefined as TContext;
    if (def.optimistic) {
      const optimisticStore: OptimisticStore = {
        getQueryData: getQueryData as OptimisticStore['getQueryData'],
        setQueryData: (<TQArgs, TQData>(
          qDef: QueryDefinition<TQArgs, TQData>,
          argsOrUpdater: TQArgs | QueryDataUpdater<TQData>,
          maybeUpdater?: QueryDataUpdater<TQData>,
        ) => {
          const hasArgs = maybeUpdater !== undefined;
          const qArgs = (hasArgs ? argsOrUpdater : undefined) as TQArgs;
          const updater = (hasArgs ? maybeUpdater : argsOrUpdater) as QueryDataUpdater<TQData>;
          const apply =
            typeof updater === 'function'
              ? (updater as (prev: TQData | undefined) => TQData | undefined)
              : () => updater;

          const cacheKey = buildCacheKey(qDef.key, qArgs);
          const existing = cache.get(cacheKey) as CacheEntry<TQData> | undefined;
          const current = existing ? existing.data() : undefined;
          const preview = apply(current);
          if (preview === undefined) {
            return;
          }

          const entry = existing ?? getOrCreateEntry(qDef, qArgs);
          if (!touchedEntries.has(entry.cacheKey)) {
            touchedEntries.set(entry.cacheKey, {
              entry: entry as CacheEntry<unknown>,
              baseServerVersion: entry.serverVersion,
            });
          }

          entry.optimisticLayers.push({
            mutationId,
            mutationKey: def.key,
            baseServerVersion: entry.serverVersion,
            status: 'pending',
            committedAfterFetchSeq: 0,
            apply,
          });
          entry.data.set(computeEffectiveData(entry));
          if (entry.status() === 'idle') {
            entry.status.set('success');
          }
          timeline.record('optimistic:apply', def.key, entry.cacheKey, `mut#${mutationId}`);
        }) as OptimisticStore['setQueryData'],
      };

      try {
        optimisticContext = def.optimistic(args as TArgs, optimisticStore);
      } catch (err: unknown) {
        for (const { entry } of touchedEntries.values()) {
          entry.optimisticLayers = entry.optimisticLayers.filter(
            (layer) => layer.mutationId !== mutationId,
          );
          entry.data.set(computeEffectiveData(entry));
        }
        throw err;
      }
    }

    try {
      const result = await def.mutate(args as TArgs);
      timeline.record('mutation:success', def.key, def.key);

      for (const { entry } of touchedEntries.values()) {
        for (const layer of entry.optimisticLayers) {
          if (layer.mutationId === mutationId) {
            layer.status = 'committed';
            layer.committedAfterFetchSeq = entry.fetchSeq;
          }
        }
      }

      const tags = def.resolveInvalidates(args as TArgs, result);
      if (tags.length > 0) {
        await invalidateInternal(tags, def.key);
      }

      for (const { entry } of touchedEntries.values()) {
        const hadRemaining = entry.optimisticLayers.some(
          (layer) => layer.mutationId === mutationId,
        );
        if (hadRemaining) {
          entry.optimisticLayers = entry.optimisticLayers.filter(
            (layer) => layer.mutationId !== mutationId,
          );
          entry.data.set(computeEffectiveData(entry));
          timeline.record('optimistic:reconcile', def.key, entry.cacheKey, 'committed');
        }
      }

      return result;
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      timeline.record('mutation:error', def.key, def.key, message);

      for (const { entry, baseServerVersion } of touchedEntries.values()) {
        const hadLayer = entry.optimisticLayers.some((layer) => layer.mutationId === mutationId);
        if (!hadLayer) {
          continue;
        }
        entry.optimisticLayers = entry.optimisticLayers.filter(
          (layer) => layer.mutationId !== mutationId,
        );
        const serverAdvanced = entry.serverVersion > baseServerVersion;
        entry.data.set(computeEffectiveData(entry));
        if (
          entry.serverData === undefined &&
          entry.optimisticLayers.length === 0 &&
          !entry.inFlight
        ) {
          entry.status.set(entry.serverStatus);
        }
        timeline.record('optimistic:rollback', def.key, entry.cacheKey, `mut#${mutationId}`);
        if (serverAdvanced) {
          timeline.record('optimistic:reconcile', def.key, entry.cacheKey, 'server-truth');
        } else if (entry.inFlight) {
          entry.pendingReconcileMutationKey = def.key;
        }
      }

      if (def.rollback) {
        const rollbackStore: OptimisticStore = {
          getQueryData: getQueryData as OptimisticStore['getQueryData'],
          setQueryData: (<TQArgs, TQData>(
            qDef: QueryDefinition<TQArgs, TQData>,
            argsOrUpdater: TQArgs | QueryDataUpdater<TQData>,
            maybeUpdater?: QueryDataUpdater<TQData>,
          ) => {
            const hasArgs = maybeUpdater !== undefined;
            const qArgs = (hasArgs ? argsOrUpdater : undefined) as TQArgs;
            const updater = (hasArgs ? maybeUpdater : argsOrUpdater) as QueryDataUpdater<TQData>;
            const cacheKey = buildCacheKey(qDef.key, qArgs);
            const touched = touchedEntries.get(cacheKey);
            if (touched && touched.entry.serverVersion > touched.baseServerVersion) {
              // Guard: never allow a stale rollback snapshot to clobber newer server truth
              return;
            }
            const existing = cache.get(cacheKey) as CacheEntry<TQData> | undefined;
            if (!existing) {
              return;
            }
            const nextValue =
              typeof updater === 'function'
                ? (updater as (prev: TQData | undefined) => TQData | undefined)(existing.serverData)
                : updater;
            if (nextValue === undefined) {
              return;
            }
            existing.serverData = nextValue;
            existing.data.set(computeEffectiveData(existing));
          }) as OptimisticStore['setQueryData'],
        };

        def.rollback(args as TArgs, err, optimisticContext, rollbackStore);
      }

      throw err;
    }
  }

  function query<TArgs, TData>(
    def: QueryDefinition<TArgs, TData>,
    args?: TArgs,
  ): QueryHandle<TData> {
    const entry = getOrCreateEntry(def, args as TArgs);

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

  function activePageCount(entry: PaginatedCacheEntry<unknown, unknown, unknown>): number {
    let maxPages = 0;
    for (const count of entry.subscribers.values()) {
      if (count > maxPages) {
        maxPages = count;
      }
    }
    return maxPages;
  }

  function syncPaginatedSignals<TItem, TCursor, TPage>(
    entry: PaginatedCacheEntry<TItem, TCursor, TPage>,
    pages: TPage[],
  ): void {
    entry.loadedPages = pages;
    const lastPage = pages[pages.length - 1];
    const nextCursor = lastPage !== undefined ? entry.getNextCursor(lastPage) : entry.initialCursor;
    entry.nextCursor = nextCursor;

    const flattened: TItem[] = [];
    if (entry.getItemId) {
      const seen = new Set<string>();
      for (const page of pages) {
        for (const item of entry.getItems(page)) {
          const id = entry.getItemId(item);
          if (!seen.has(id)) {
            seen.add(id);
            flattened.push(item);
          }
        }
      }
    } else {
      for (const page of pages) {
        for (const item of entry.getItems(page)) {
          flattened.push(item);
        }
      }
    }

    entry.pages.set([...pages]);
    entry.items.set(flattened);
    entry.pageCount.set(pages.length);
    entry.hasNextPage.set(pages.length > 0 && nextCursor !== null && nextCursor !== undefined);
  }

  function flushPendingPaginatedRefetch<TItem, TCursor, TPage>(
    entry: PaginatedCacheEntry<TItem, TCursor, TPage>,
  ): void {
    if (!entry.pendingRefetch) {
      return;
    }
    entry.pendingRefetch = false;
    if (entry.subscribers.size > 0) {
      void revalidatePaginatedEntry(entry, 'invalidate');
    } else {
      entry.stale = true;
    }
  }

  function waitForPaginatedSettlement(
    entry: PaginatedCacheEntry<unknown, unknown, unknown>,
    initial: Promise<void>,
  ): Promise<void> {
    return initial.then(() => {
      const next = entry.inFlight ?? entry.nextPageInFlight;
      return next ? waitForPaginatedSettlement(entry, next) : undefined;
    });
  }

  function revalidatePaginatedEntry<TItem, TCursor, TPage>(
    entry: PaginatedCacheEntry<TItem, TCursor, TPage>,
    reason: 'initial' | 'invalidate' | 'stale',
  ): Promise<void> {
    const controller = new AbortController();
    entry.abortController = controller;
    entry.stale = false;
    entry.pendingRefetch = false;
    entry.status.set('loading');
    entry.isLoading.set(true);
    entry.error.set(undefined);

    const subscribedDepth = activePageCount(
      entry as PaginatedCacheEntry<unknown, unknown, unknown>,
    );
    const targetPages = Math.max(1, subscribedDepth);

    if (reason !== 'initial') {
      timeline.record(
        'paginate:revalidate',
        entry.queryKey,
        entry.cacheKey,
        `pages=${targetPages}, strategy=sequential-cursor-chain`,
      );
    }

    const request = (async () => {
      try {
        const nextPages: TPage[] = [];
        let cursor: TCursor | undefined = entry.initialCursor;

        for (let pageNumber = 1; pageNumber <= targetPages; pageNumber += 1) {
          if (controller.signal.aborted || entry.abortController !== controller) {
            return;
          }

          if (reason === 'initial') {
            timeline.record(
              'paginate:load-page',
              entry.queryKey,
              entry.cacheKey,
              `page=${pageNumber}, cursor=${cursor === undefined ? 'initial' : String(cursor)}`,
            );
            timeline.record('fetch:start', entry.queryKey, entry.cacheKey, `page=${pageNumber}`);
          } else {
            timeline.record(
              'fetch:start',
              entry.queryKey,
              entry.cacheKey,
              `${reason} page=${pageNumber}/${targetPages}`,
            );
          }

          const page = await entry.fetchPage({ signal: controller.signal, cursor });
          if (controller.signal.aborted || entry.abortController !== controller) {
            return;
          }

          nextPages.push(page);
          const nextCursor = entry.getNextCursor(page);
          const pageItems = entry.getItems(page);

          timeline.record(
            'fetch:success',
            entry.queryKey,
            entry.cacheKey,
            reason === 'initial'
              ? `page=${pageNumber}, items=${pageItems.length}, hasNext=${nextCursor !== null && nextCursor !== undefined}`
              : `page=${pageNumber}/${targetPages}, items=${pageItems.length}`,
          );

          if (nextCursor === null || nextCursor === undefined) {
            break;
          }
          cursor = nextCursor;
        }

        if (controller.signal.aborted || entry.abortController !== controller) {
          return;
        }

        entry.inFlight = null;
        entry.abortController = null;
        syncPaginatedSignals(entry, nextPages);
        entry.error.set(undefined);
        entry.status.set('success');
        entry.isLoading.set(false);

        if (reason !== 'initial') {
          timeline.record(
            'paginate:revalidate',
            entry.queryKey,
            entry.cacheKey,
            `completed pages=${nextPages.length}, fetches=${nextPages.length}, items=${entry.items().length}`,
          );
        }

        flushPendingPaginatedRefetch(entry);
      } catch (err: unknown) {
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
        flushPendingPaginatedRefetch(entry);
      }
    })();

    entry.inFlight = request;
    return request;
  }

  function loadNextPageForEntry<TItem, TCursor, TPage>(
    entry: PaginatedCacheEntry<TItem, TCursor, TPage>,
    subscriberId: number,
  ): Promise<void> {
    if (entry.nextPageInFlight) {
      timeline.record('dedup:join', entry.queryKey, entry.cacheKey, `sub#${subscriberId}`);
      return entry.nextPageInFlight;
    }

    const run = async (): Promise<void> => {
      if (entry.inFlight) {
        await entry.inFlight;
      }
      if (!entry.subscribers.has(subscriberId)) {
        return;
      }
      const cursor = entry.nextCursor;
      if (entry.loadedPages.length === 0 || cursor === null || cursor === undefined) {
        return;
      }

      const targetPage = entry.loadedPages.length + 1;
      const prevSubCount = entry.subscribers.get(subscriberId) ?? 1;
      if (targetPage > prevSubCount) {
        entry.subscribers.set(subscriberId, targetPage);
      }

      const controller = new AbortController();
      entry.abortController = controller;
      entry.isFetchingNextPage.set(true);
      entry.error.set(undefined);

      timeline.record(
        'paginate:load-page',
        entry.queryKey,
        entry.cacheKey,
        `page=${targetPage}, cursor=${String(cursor)}`,
      );
      timeline.record('fetch:start', entry.queryKey, entry.cacheKey, `page=${targetPage}`);

      try {
        const page = await entry.fetchPage({ signal: controller.signal, cursor });
        if (controller.signal.aborted || entry.abortController !== controller) {
          return;
        }
        entry.nextPageInFlight = null;
        entry.abortController = null;
        syncPaginatedSignals(entry, [...entry.loadedPages, page]);
        entry.isFetchingNextPage.set(false);
        entry.status.set('success');
        entry.isLoading.set(false);

        const nextCursor = entry.getNextCursor(page);
        timeline.record(
          'fetch:success',
          entry.queryKey,
          entry.cacheKey,
          `page=${targetPage}, items=${entry.getItems(page).length}, hasNext=${nextCursor !== null && nextCursor !== undefined}`,
        );

        flushPendingPaginatedRefetch(entry);
      } catch (err: unknown) {
        if (controller.signal.aborted || entry.abortController !== controller) {
          return;
        }
        entry.nextPageInFlight = null;
        entry.abortController = null;
        entry.isFetchingNextPage.set(false);
        entry.error.set(err);
        const message = err instanceof Error ? err.message : String(err);
        timeline.record('fetch:error', entry.queryKey, entry.cacheKey, message);
        flushPendingPaginatedRefetch(entry);
      }
    };

    const promise = run();
    entry.nextPageInFlight = promise;
    return promise.finally(() => {
      if (entry.nextPageInFlight === promise) {
        entry.nextPageInFlight = null;
      }
    });
  }

  function invalidatePaginatedEntry(
    entry: PaginatedCacheEntry<unknown, unknown, unknown>,
    reason: 'invalidate',
  ): Promise<void> | null {
    if (entry.subscribers.size === 0) {
      entry.stale = true;
      timeline.record('cache:stale', entry.queryKey, entry.cacheKey, reason);
      return null;
    }

    const activePromise = entry.inFlight ?? entry.nextPageInFlight;
    if (activePromise) {
      entry.pendingRefetch = true;
      timeline.record('invalidate:coalesce', entry.queryKey, entry.cacheKey, 'trailing-refetch');
      return waitForPaginatedSettlement(entry, activePromise);
    }

    return revalidatePaginatedEntry(entry, reason);
  }

  function getOrCreatePaginatedEntry<TArgs, TItem, TCursor, TPage>(
    def: PaginatedQueryDefinition<TArgs, TItem, TCursor, TPage>,
    args: TArgs,
  ): PaginatedCacheEntry<TItem, TCursor, TPage> {
    const cacheKey = buildCacheKey(def.key, args);
    let entry = paginatedCache.get(cacheKey) as
      | PaginatedCacheEntry<TItem, TCursor, TPage>
      | undefined;

    if (!entry) {
      entry = {
        queryKey: def.key,
        cacheKey,
        tags: def.resolveTags(args),
        initialCursor: def.initialCursor,
        fetchPage: (ctx) => def.fetchPage(args, ctx),
        getItems: def.getItems,
        getNextCursor: def.getNextCursor,
        getItemId: def.getItemId,
        items: createSignal<readonly TItem[]>([]),
        pages: createSignal<readonly TPage[]>([]),
        pageCount: createSignal<number>(0),
        hasNextPage: createSignal<boolean>(false),
        error: createSignal<unknown>(undefined),
        status: createSignal<QueryStatus>('idle'),
        isLoading: createSignal<boolean>(false),
        isFetchingNextPage: createSignal<boolean>(false),
        subscribers: new Map<number, number>(),
        loadedPages: [],
        nextCursor: def.initialCursor,
        stale: false,
        pendingRefetch: false,
        inFlight: null,
        nextPageInFlight: null,
        abortController: null,
      };
      paginatedCache.set(
        cacheKey,
        entry as PaginatedCacheEntry<unknown, unknown, unknown>,
      );
      indexEntryTags(entry);
    }

    return entry;
  }

  function paginatedQuery<TArgs, TItem, TCursor, TPage>(
    def: PaginatedQueryDefinition<TArgs, TItem, TCursor, TPage>,
    args?: TArgs,
  ): PaginatedQueryHandle<TItem, TPage> {
    const entry = getOrCreatePaginatedEntry(def, args as TArgs);
    const subscriberId = ++nextSubscriberId;
    const initialSubscribedPages = Math.max(1, entry.loadedPages.length);
    entry.subscribers.set(subscriberId, initialSubscribedPages);
    timeline.record('subscribe', entry.queryKey, entry.cacheKey, `sub#${subscriberId}`);

    if (entry.inFlight) {
      timeline.record('dedup:join', entry.queryKey, entry.cacheKey, `sub#${subscriberId}`);
    } else if (entry.status() === 'success' && !entry.stale && entry.loadedPages.length > 0) {
      timeline.record('cache:hit', entry.queryKey, entry.cacheKey, `sub#${subscriberId}`);
    } else {
      void revalidatePaginatedEntry(entry, entry.stale ? 'stale' : 'initial');
    }

    let disposed = false;
    const listenerCleanups = new Set<() => void>();
    const isDisposed = () => disposed;

    const handle: PaginatedQueryHandle<TItem, TPage> = {
      items: createScopedSignal(entry.items, listenerCleanups, isDisposed),
      pages: createScopedSignal(entry.pages, listenerCleanups, isDisposed),
      pageCount: createScopedSignal(entry.pageCount, listenerCleanups, isDisposed),
      hasNextPage: createScopedSignal(entry.hasNextPage, listenerCleanups, isDisposed),
      error: createScopedSignal(entry.error, listenerCleanups, isDisposed),
      status: createScopedSignal(entry.status, listenerCleanups, isDisposed),
      isLoading: createScopedSignal(entry.isLoading, listenerCleanups, isDisposed),
      isFetchingNextPage: createScopedSignal(
        entry.isFetchingNextPage,
        listenerCleanups,
        isDisposed,
      ),
      loadNextPage() {
        if (disposed) {
          return Promise.resolve();
        }
        return loadNextPageForEntry(entry, subscriberId);
      },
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
          if (entry.pendingRefetch) {
            entry.pendingRefetch = false;
            entry.stale = true;
          }
          if (entry.abortController) {
            entry.abortController.abort();
            entry.abortController = null;
            entry.inFlight = null;
            entry.nextPageInFlight = null;
            if (entry.status() === 'loading') {
              entry.status.set('idle');
              entry.isLoading.set(false);
            }
            entry.isFetchingNextPage.set(false);
          }
          timeline.record('entry:inactive', entry.queryKey, entry.cacheKey);
        } else {
          const remainingPages = activePageCount(
            entry as PaginatedCacheEntry<unknown, unknown, unknown>,
          );
          if (entry.loadedPages.length > remainingPages) {
            const dropped = entry.loadedPages.length - remainingPages;
            syncPaginatedSignals(entry, entry.loadedPages.slice(0, remainingPages));
            timeline.record(
              'paginate:page-inactive',
              entry.queryKey,
              entry.cacheKey,
              `activePages=${remainingPages}, droppedPages=${dropped}`,
            );
          }
        }
      },
    };

    return handle;
  }

  function connectSse(sseOptions: SseChannelOptions = {}): RealtimeChannelHandle {
    return createSseChannel(sseOptions, {
      timeline,
      invalidate: (tags, invOpts) => invalidate(tags, invOpts),
    });
  }

  function connectWebSocket<TMessage = unknown>(
    wsOptions: WebSocketChannelOptions<TMessage>,
  ): RealtimeChannelHandle {
    return createWebSocketChannel(wsOptions, { timeline });
  }

  function inspect(): ClientSnapshot {
    const entries: CacheEntrySnapshot[] = [];

    for (const entry of cache.values()) {
      entries.push({
        kind: 'query',
        queryKey: entry.queryKey,
        cacheKey: entry.cacheKey,
        tags: [...entry.tags],
        subscriberCount: entry.subscribers.size,
        status: entry.status(),
        stale: entry.stale,
        inFlight: entry.inFlight !== null,
        polling: entry.pollTimer !== null,
        optimisticLayerCount: entry.optimisticLayers.length,
      });
    }

    for (const entry of paginatedCache.values()) {
      entries.push({
        kind: 'paginated',
        queryKey: entry.queryKey,
        cacheKey: entry.cacheKey,
        tags: [...entry.tags],
        subscriberCount: entry.subscribers.size,
        status: entry.status(),
        stale: entry.stale,
        inFlight: entry.inFlight !== null || entry.nextPageInFlight !== null,
        polling: false,
        optimisticLayerCount: 0,
        pageCount: entry.pageCount(),
        itemCount: entry.items().length,
      });
    }

    entries.sort((a, b) => a.cacheKey.localeCompare(b.cacheKey));

    const tagMap: Record<string, readonly string[]> = {};
    for (const [tag, keys] of Array.from(tagIndex.entries()).sort(([a], [b]) =>
      a.localeCompare(b),
    )) {
      tagMap[tag] = Array.from(keys).sort((a, b) => a.localeCompare(b));
    }

    return {
      entries,
      tagIndex: tagMap,
    };
  }

  return {
    query: query as SpikeClient['query'],
    paginatedQuery: paginatedQuery as SpikeClient['paginatedQuery'],
    mutate: mutate as SpikeClient['mutate'],
    invalidate,
    getQueryData: getQueryData as SpikeClient['getQueryData'],
    setQueryData: setQueryData as SpikeClient['setQueryData'],
    connectSse,
    connectWebSocket,
    getTimeline: () => timeline.getEvents(),
    clearTimeline: () => timeline.clear(),
    onTimeline: (listener) => timeline.subscribe(listener),
    inspect,
  };
}
