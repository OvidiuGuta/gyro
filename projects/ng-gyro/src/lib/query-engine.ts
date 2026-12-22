import { isPlatformServer } from '@angular/common';
import {
  DestroyRef,
  DOCUMENT,
  EnvironmentInjector,
  inject,
  Injectable,
  PLATFORM_ID,
  runInInjectionContext,
  signal,
  untracked,
} from '@angular/core';
import type { ActionDefinition } from './action';
import type {
  ChannelControls,
  ChannelDefinition,
  ChannelEventContext,
  ResolvedChannel,
} from './channel';
import { GYRO_CONFIG } from './config-token';
import { ɵGYRO_CHANNEL_INTERCEPTOR, ɵGYRO_HANDLER_INTERCEPTOR } from './interceptor';
import type { MutationDefinition } from './mutation';
import {
  normalizePollInterval,
  type PollIntervalInput,
  type QueryContext,
  type QueryDataUpdater,
  type QueryDefinition,
  type QueryStatus,
  type ResolvedQuery,
} from './query';
import type { Tag } from './tag';

/** The shared record behind every ref to one definition and args, holding the server's data. */
export class CacheEntry<TData> {
  /** The authoritative data from the last successful fetch or `setQueryData` write. */
  readonly serverData = signal<TData | undefined>(undefined);
  /** Bumped on every write to `serverData`, so later writers can tell when it moved on. */
  serverVersion = 0;
  readonly error = signal<unknown>(undefined);
  readonly status = signal<QueryStatus>('pending');
  readonly isFetching = signal(false);
  /** Set once the entry leaves the cache, so a ref still holding it looks its args up afresh. */
  readonly evicted = signal(false);
  /** Active subscribers mapped to their effective positive finite poll interval, or `undefined` when not polling. */
  readonly subscribers = new Map<object, number | undefined>();
  /** Set when invalidated while unsubscribed; cleared when the next fetch starts. */
  stale = false;
  /** Collapses invalidations arriving mid-fetch into at most one Trailing Refetch on settlement. */
  pendingRefetch = false;
  /** The controller whose `signal` the in-flight fetch's handler holds; unset once it settles. */
  controller: AbortController | undefined;
  /** Timestamp (`Date.now()`) of the last fetch settlement (success or error) or `setQueryData` write, for fixed-delay polling. */
  lastSettledAt: number | undefined;
  /** Pending fixed-delay poll timer handle, cleared on fetch start, zero subscribers, eviction, or reset. */
  pollTimer: ReturnType<typeof setTimeout> | undefined;

  /**
   * @param run the definition's handler bound to this entry's args
   * @param tags the tags resolved from this entry's args
   * @param pollIntervalMs normalized positive finite default polling interval, or `undefined` when disabled
   * @param removeFromDefinition drops this entry from its definition's entries, on eviction
   */
  constructor(
    readonly run: (ctx: QueryContext) => Promise<TData>,
    readonly tags: readonly Tag[],
    readonly pollIntervalMs: number | undefined,
    readonly removeFromDefinition: () => void,
  ) {}
}

/** What the engine keeps per definition: its Setup Factory's result and its entries by args key. */
interface DefinitionCache {
  readonly query: ResolvedQuery<never, unknown>;
  readonly entries: Map<string, CacheEntry<unknown>>;
}

/** Per-channel runtime state owned by `QueryEngine` for one root injector. */
interface ChannelRuntime {
  readonly def: ChannelDefinition<never>;
  /** Unique token identifying the current active connection; `undefined` when disconnected. */
  session: object | undefined;
  cleanup: (() => void) | undefined;
  readonly pendingTags: Set<Tag>;
  invalidateAll: boolean;
  coalesceTimer: ReturnType<typeof setTimeout> | undefined;
}

/**
 * Gyro's cache for one root injector: owns the Setup Factory results, the Cache Entries, the
 * Tag Index and the idle set, and runs fetches.
 * On the server platform it never calls a handler, so every entry stays `pending`; Setup
 * Factories still run, so definitions and their tags resolve the same on both platforms.
 * Internal; components reach it only through `injectQuery`, `injectMutation`, `injectAction` and `injectGyro`.
 */
@Injectable({ providedIn: 'root' })
export class QueryEngine {
  private readonly injector = inject(EnvironmentInjector);
  private readonly maxIdleEntries: number;
  private readonly interceptor = inject(ɵGYRO_HANDLER_INTERCEPTOR, { optional: true });
  private readonly channelInterceptor = inject(ɵGYRO_CHANNEL_INTERCEPTOR, { optional: true });
  private readonly document = inject(DOCUMENT, { optional: true });
  readonly isServer = isPlatformServer(inject(PLATFORM_ID));
  private readonly _epoch = signal(0);
  /** Monotonic generation bumped on `reset()`, so refs detach and pre-reset work can be distinguished. */
  readonly epoch = this._epoch.asReadonly();
  // Keyed by the definition object itself, a definition's identity being its module export.
  // `never` args admit every definition.
  private readonly definitions = new Map<QueryDefinition<never, unknown>, DefinitionCache>();
  /** Resolved Setup Factory results for mutations, actions, and channels, cached once per root injector. */
  private readonly setups = new Map<object, unknown>();
  /** Controllers for in-flight mutations and actions, aborted only by `reset()`. */
  private readonly activeWrites = new Set<AbortController>();
  /** Tag to the entries that carry it, filled as entries are created, for invalidation to resolve. */
  private readonly tagIndex = new Map<Tag, Set<CacheEntry<unknown>>>();
  /**
   * Entries with no subscriber, least recently used first: a Set keeps insertion order, and an
   * entry is re-inserted each time it goes idle. A new entry, or one just looked up, joins it only
   * once its last subscriber leaves, or once the caller that looked it up releases it unsubscribed.
   */
  private readonly idle = new Set<CacheEntry<unknown>>();
  /** Subscribed entries with an active poll interval, paused/resumed on tab visibility changes. */
  private readonly pollingEntries = new Set<CacheEntry<unknown>>();
  /** Deduplicated Change Channel runtime records configured via `provideGyro({ channels })`. */
  private readonly channelRuntimes: ChannelRuntime[];
  /** Total active query subscriptions across all entries, used for 0->1 lazy channel activation. */
  private activeSubscriberCount = 0;
  private destroyed = false;

  constructor() {
    const config = inject(GYRO_CONFIG);
    this.maxIdleEntries = config.maxIdleEntries;
    const uniqueChannels = [...new Set(config.channels)];
    this.channelRuntimes = uniqueChannels.map((def) => ({
      def,
      session: undefined,
      cleanup: undefined,
      pendingTags: new Set(),
      invalidateAll: false,
      coalesceTimer: undefined,
    }));
    this.channelInterceptor?.register(uniqueChannels);

    const destroyRef = inject(DestroyRef);
    if (!this.isServer && this.document) {
      const doc = this.document;
      const onVisibilityChange = () => this.handleVisibilityChange();
      doc.addEventListener('visibilitychange', onVisibilityChange);
      destroyRef.onDestroy(() => doc.removeEventListener('visibilitychange', onVisibilityChange));
    }
    destroyRef.onDestroy(() => {
      this.destroyed = true;
      for (const entry of this.pollingEntries) {
        this.clearPollTimer(entry);
      }
      this.pollingEntries.clear();
      this.disconnectChannels();
    });
  }

  /**
   * The entry for `def` and `args`, created on first use. Args equal in value share one entry.
   * The first call for `def` runs its Setup Factory.
   * The entry leaves the idle set here as well as on `subscribe`, so it stays cached until the
   * caller subscribes; a caller that moves on first hands it back with `release`. Another caller
   * leaving can still put it back and evict it before this one subscribes: a caller tracks
   * `evicted` and looks up again when it flips, never subscribing to an entry out of the cache.
   */
  entryFor<TArgs, TData>(def: QueryDefinition<TArgs, TData>, args: TArgs): CacheEntry<TData> {
    const cache = this.definitions.get(def) ?? this.setUp(def);
    // Safe, both casts: `cache` was created by `setUp` from `def`, so its query and every entry
    // under it carry `def`'s args and data types.
    const query = cache.query as ResolvedQuery<TArgs, TData>;
    const key = ɵcanonicalArgsKey(args);
    const existing = cache.entries.get(key) as CacheEntry<TData> | undefined;
    if (existing) {
      this.idle.delete(existing);
      return existing;
    }

    const interceptor = this.interceptor;
    const run = interceptor
      ? // Safe: the interceptor returns `TData` for `def`, bypassing the real handler and schema.
        (ctx: QueryContext) => interceptor.execute(def, args, ctx) as Promise<TData>
      : (ctx: QueryContext) => query.handler(args, ctx);
    const entry = new CacheEntry(run, query.tags(args), query.pollIntervalMs, () =>
      cache.entries.delete(key),
    );
    cache.entries.set(key, entry);
    for (const tag of entry.tags) {
      const tagged = this.tagIndex.get(tag) ?? new Set();
      this.tagIndex.set(tag, tagged.add(entry));
    }
    return entry;
  }

  /**
   * Subscribes to the entry with an optional per-subscriber `pollIntervalMs` override.
   * Fetches unless it already holds fresh data or a fetch is running, so concurrent subscribers
   * share one request. Never fetches on the server platform.
   */
  subscribe(
    entry: CacheEntry<unknown>,
    subscriber: object,
    pollIntervalMs?: PollIntervalInput,
  ): void {
    // Untracked: subscribing reads and writes entry signals, and must not leak into a caller's reactive context.
    untracked(() => {
      const isNew = !entry.subscribers.has(subscriber);
      entry.subscribers.set(
        subscriber,
        resolveSubscriberPollInterval(entry.pollIntervalMs, pollIntervalMs),
      );
      this.idle.delete(entry);
      if (isNew) {
        this.activeSubscriberCount++;
        if (!this.isServer && !this.destroyed && this.activeSubscriberCount === 1) {
          this.connectChannels();
        }
      }
      if (this.isServer || entry.isFetching()) return;
      if (entry.status() === 'success' && !entry.stale) {
        this.schedulePoll(entry);
        return;
      }
      void this.fetch(entry);
    });
  }

  /**
   * Updates an active subscriber's `pollIntervalMs` override and immediately reschedules polling
   * using the entry's new shortest active interval.
   */
  updatePollInterval(
    entry: CacheEntry<unknown>,
    subscriber: object,
    pollIntervalMs: PollIntervalInput,
  ): void {
    // Untracked: rescheduling reads entry signals and must not leak into a caller's reactive context.
    untracked(() => {
      if (!entry.subscribers.has(subscriber)) return;
      const next = resolveSubscriberPollInterval(entry.pollIntervalMs, pollIntervalMs);
      if (entry.subscribers.get(subscriber) === next) return;
      entry.subscribers.set(subscriber, next);
      this.schedulePoll(entry);
    });
  }

  /**
   * Invalidates one entry: refetches if subscribed, queues a Trailing Refetch if already fetching,
   * or marks it stale with zero background fetches if unsubscribed. No-op on the server platform.
   */
  invalidateEntry(entry: CacheEntry<unknown>): void {
    if (this.isServer) return;
    // Untracked: invalidation reads and writes entry signals, and must not leak into a caller's reactive context.
    untracked(() => {
      if (entry.evicted()) return;
      if (entry.isFetching()) {
        entry.pendingRefetch = true;
        return;
      }
      if (entry.subscribers.size > 0) {
        void this.fetch(entry);
      } else {
        entry.stale = true;
      }
    });
  }

  /**
   * Resolves all entries carrying any of `tags` in one deduped pass and invalidates each once.
   * No-op on the server platform.
   */
  invalidateTags(tags: readonly Tag[]): void {
    if (this.isServer || tags.length === 0) return;
    const matched = new Set<CacheEntry<unknown>>();
    for (const tag of tags) {
      const entries = this.tagIndex.get(tag);
      if (entries) {
        for (const entry of entries) matched.add(entry);
      }
    }
    for (const entry of matched) this.invalidateEntry(entry);
  }

  /**
   * Invalidates every cached entry across all definitions: refetches subscribed entries, queues a
   * Trailing Refetch for fetching entries, and marks unsubscribed warm entries `stale` with zero
   * background fetches. No-op on the server platform.
   */
  invalidateAllEntries(): void {
    if (this.isServer) return;
    for (const cache of this.definitions.values()) {
      for (const entry of cache.entries.values()) {
        this.invalidateEntry(entry);
      }
    }
  }

  /**
   * Synchronously writes or updates cached data for `(def, args)` without fetching or re-running
   * `query.schema`. An updater returning `undefined` is a no-op (never creating cold entries or
   * mutating existing ones). A non-`undefined` result seeds a cold idle entry (subject to
   * `maxIdleEntries`) or updates an existing entry, aborts and supersedes any in-flight fetch,
   * clears `stale`, `error`, and `pendingRefetch`, sets `status` to `'success'`, increments
   * `serverVersion`, and resets any active poll countdown from the write timestamp.
   */
  setQueryData<TArgs, TData>(
    def: QueryDefinition<TArgs, TData>,
    args: TArgs,
    updater: QueryDataUpdater<TData>,
  ): void {
    let aborted: AbortController | undefined;
    // Untracked: reading and writing entry signals must not leak into a caller's reactive context.
    untracked(() => {
      const key = ɵcanonicalArgsKey(args);
      // Safe: entries stored under `def` carry `def`'s `TData`.
      const existing = this.definitions.get(def)?.entries.get(key) as CacheEntry<TData> | undefined;
      const isUpdater = typeof updater === 'function';
      const next = isUpdater
        ? // Safe: `updater` is the function branch of `QueryDataUpdater<TData>`.
          (updater as (prev: TData | undefined) => TData | undefined)(existing?.serverData())
        : updater;
      if (isUpdater && next === undefined) return;

      const entry = existing ?? this.entryFor(def, args);
      if (existing) this.idle.delete(existing);
      aborted = entry.controller;
      entry.controller = undefined;
      entry.pendingRefetch = false;
      entry.isFetching.set(false);
      // Safe: `isUpdater` returning `undefined` exited above; any remaining value is `TData`.
      entry.serverData.set(next as TData);
      entry.serverVersion++;
      entry.stale = false;
      entry.error.set(undefined);
      entry.status.set('success');
      entry.lastSettledAt = Date.now();
      if (entry.subscribers.size > 0) {
        this.schedulePoll(entry);
      } else {
        this.release(entry);
      }
    });
    aborted?.abort();
  }

  /**
   * Runs a mutation's handler (resolving its Setup Factory once per root injector on first use),
   * tracking its `AbortController` for `reset()`. On success, triggers background tag invalidation
   * without awaiting refetches, unless `reset()` advanced `epoch` while the call was in flight.
   */
  async runMutation<TArgs, TData>(
    def: MutationDefinition<TArgs, TData>,
    args: TArgs,
  ): Promise<TData> {
    const mutation = this.resolveSetup(def);
    const startEpoch = untracked(this.epoch);
    const controller = new AbortController();
    this.activeWrites.add(controller);
    try {
      const result = this.interceptor
        ? // Safe: the interceptor returns `TData` for `def`, bypassing the real handler and schema.
          ((await this.interceptor.execute(def, args, { signal: controller.signal })) as TData)
        : await mutation.handler(args, { signal: controller.signal });
      if (untracked(this.epoch) === startEpoch) {
        this.invalidateTags(mutation.invalidates(args, result));
      }
      return result;
    } finally {
      this.activeWrites.delete(controller);
    }
  }

  /**
   * Runs an action's handler (resolving its Setup Factory once per root injector on first use),
   * tracking its `AbortController` for `reset()`. Never reads, writes, or invalidates any Cache Entry.
   */
  async runAction<TArgs, TData>(def: ActionDefinition<TArgs, TData>, args: TArgs): Promise<TData> {
    const action = this.resolveSetup(def);
    const controller = new AbortController();
    this.activeWrites.add(controller);
    try {
      return this.interceptor
        ? // Safe: the interceptor returns `TData` for `def`, bypassing the real handler and schema.
          ((await this.interceptor.execute(def, args, { signal: controller.signal })) as TData)
        : await action.handler(args, { signal: controller.signal });
    } finally {
      this.activeWrites.delete(controller);
    }
  }

  /**
   * Drops every cached entry, clears the Tag Index and idle set, bumps the monotonic epoch,
   * disconnects every active Change Channel (cancelling pending coalescing timers), and aborts
   * every in-flight query fetch and write. Safe when empty or on the server platform.
   */
  reset(): void {
    const controllers: AbortController[] = [...this.activeWrites];
    this.activeWrites.clear();
    // Untracked: resetting writes entry and epoch signals and must not leak into a caller's reactive context.
    untracked(() => {
      this._epoch.update((n) => n + 1);
      for (const cache of this.definitions.values()) {
        for (const entry of cache.entries.values()) {
          this.clearPollTimer(entry);
          if (entry.controller) {
            controllers.push(entry.controller);
            entry.controller = undefined;
          }
          entry.pendingRefetch = false;
          entry.subscribers.clear();
          entry.evicted.set(true);
        }
        cache.entries.clear();
      }
      this.tagIndex.clear();
      this.idle.clear();
      this.pollingEntries.clear();
      this.activeSubscriberCount = 0;
    });
    for (const controller of controllers) controller.abort();
    this.disconnectChannels();
  }

  /**
   * Releases one subscription taken by `subscribe`. If other subscribers remain, immediately
   * recalculates the entry's shortest poll interval; the last one leaving stops polling and idles
   * the entry, as `release` does. A running fetch carries on either way: an evicted entry is out
   * of every lookup, so its late result lands where nothing reads it.
   */
  unsubscribe(entry: CacheEntry<unknown>, subscriber: object): void {
    // Untracked: rescheduling reads entry signals and must not leak into a caller's reactive context.
    untracked(() => {
      if (!entry.subscribers.delete(subscriber)) return;
      this.activeSubscriberCount--;
      if (entry.subscribers.size === 0) {
        this.pollingEntries.delete(entry);
        this.clearPollTimer(entry);
      } else {
        this.schedulePoll(entry);
      }
    });
    this.release(entry);
  }

  /**
   * Hands back an entry the caller looked up but left without subscribing. With no subscriber it
   * becomes the most recently used idle entry, evicting the least recently used once the set
   * passes its bound. An entry already evicted stays out.
   */
  release(entry: CacheEntry<unknown>): void {
    // Untracked: a caller's effect must not track `evicted`, nor the writes an eviction makes.
    untracked(() => {
      if (entry.subscribers.size > 0 || entry.evicted()) return;
      this.idle.add(entry);
      for (const oldest of this.idle) {
        if (this.idle.size <= this.maxIdleEntries) break;
        this.evict(oldest);
      }
    });
  }

  /**
   * Forgets an idle entry: out of the idle set, its definition's entries and the Tag Index, and
   * flagged evicted for any ref that looked it up but has not subscribed yet.
   */
  private evict(entry: CacheEntry<unknown>) {
    this.pollingEntries.delete(entry);
    this.clearPollTimer(entry);
    this.idle.delete(entry);
    entry.removeFromDefinition();
    entry.evicted.set(true);
    for (const tag of entry.tags) {
      const tagged = this.tagIndex.get(tag);
      tagged?.delete(entry);
      if (tagged?.size === 0) this.tagIndex.delete(tag);
    }
  }

  /**
   * Runs `def`'s Setup Factory in this root injector, outside any caller's reactive context, so
   * it may `inject()` and its signal reads track nothing.
   */
  private setUp(def: QueryDefinition<never, unknown>): DefinitionCache {
    const query = untracked(() => runInInjectionContext(this.injector, def.setup));
    const cache = { query, entries: new Map() };
    this.definitions.set(def, cache);
    return cache;
  }

  /** Runs a mutation's, action's, or channel's Setup Factory once in this root injector and caches the result. */
  private resolveSetup<T>(def: { readonly setup: () => T }): T {
    const existing = this.setups.get(def);
    if (existing !== undefined) {
      // Safe: `setups` only stores the result returned by `def.setup()`.
      return existing as T;
    }
    const resolved = untracked(() => runInInjectionContext(this.injector, def.setup));
    this.setups.set(def, resolved);
    return resolved;
  }

  /**
   * Runs the entry's handler once and never rejects. If the entry was evicted or superseded by
   * `setQueryData` before settlement, the result or error is discarded completely without touching
   * signals, `pendingRefetch`, or poll timing. Otherwise the settlement lands in the entry,
   * whatever subscribers moved on to meanwhile. If a `pendingRefetch` was queued mid-fetch,
   * settlement re-enters `fetch` when subscribers remain (and the entry is not evicted on a
   * non-server platform), or marks the entry `stale` otherwise.
   */
  private async fetch<TData>(entry: CacheEntry<TData>) {
    this.clearPollTimer(entry);
    entry.stale = false;
    entry.isFetching.set(true);
    const controller = new AbortController();
    entry.controller = controller;
    try {
      const data = await entry.run({ signal: controller.signal });
      if (entry.evicted() || entry.controller !== controller) return;
      entry.serverData.set(data);
      entry.serverVersion++;
      entry.error.set(undefined);
      entry.status.set('success');
    } catch (error) {
      if (entry.evicted() || entry.controller !== controller) return;
      entry.error.set(error);
      entry.status.set('error');
    } finally {
      if (entry.controller === controller) {
        entry.controller = undefined;
        if (!entry.evicted()) entry.lastSettledAt = Date.now();
        if (entry.pendingRefetch) {
          entry.pendingRefetch = false;
          if (entry.subscribers.size > 0 && !entry.evicted() && !this.isServer) {
            void this.fetch(entry);
          } else {
            entry.stale = true;
            entry.isFetching.set(false);
          }
        } else {
          entry.isFetching.set(false);
          this.schedulePoll(entry);
        }
      }
    }
  }

  /** Returns the shortest active poll interval across all subscribers of `entry`, or `undefined`. */
  private effectivePollInterval(entry: CacheEntry<unknown>): number | undefined {
    let shortest: number | undefined;
    for (const interval of entry.subscribers.values()) {
      if (interval !== undefined && (shortest === undefined || interval < shortest)) {
        shortest = interval;
      }
    }
    return shortest;
  }

  /** Clears any pending poll timer on `entry`. */
  private clearPollTimer(entry: CacheEntry<unknown>) {
    if (entry.pollTimer !== undefined) {
      clearTimeout(entry.pollTimer);
      entry.pollTimer = undefined;
    }
  }

  /** Returns true when the browser tab is hidden (`document.visibilityState === 'hidden'`). */
  private isHidden(): boolean {
    return this.document?.visibilityState === 'hidden';
  }

  /** Pauses all active poll timers on hidden and resumes subscribed polling entries on visible. */
  private handleVisibilityChange() {
    // Untracked: visibility callbacks read/write entry signals and must not leak into any reactive context.
    untracked(() => {
      if (this.isHidden()) {
        for (const entry of this.pollingEntries) {
          this.clearPollTimer(entry);
        }
      } else {
        for (const entry of this.pollingEntries) {
          this.schedulePoll(entry);
        }
      }
    });
  }

  /**
   * Schedules the next fixed-delay poll tick for `entry` based on `lastSettledAt`.
   * Fetches immediately when overdue (`remaining <= 0`); otherwise schedules a single `setTimeout`.
   */
  private schedulePoll(entry: CacheEntry<unknown>) {
    this.clearPollTimer(entry);
    const interval = this.effectivePollInterval(entry);
    if (
      interval === undefined ||
      this.isServer ||
      entry.subscribers.size === 0 ||
      entry.evicted()
    ) {
      this.pollingEntries.delete(entry);
      return;
    }
    this.pollingEntries.add(entry);
    if (entry.isFetching() || this.isHidden()) {
      return;
    }
    const remaining =
      entry.lastSettledAt === undefined ? interval : interval - (Date.now() - entry.lastSettledAt);
    if (remaining <= 0) {
      void this.fetch(entry);
      return;
    }
    entry.pollTimer = setTimeout(() => {
      entry.pollTimer = undefined;
      this.onPollTick(entry);
    }, remaining);
  }

  /** Executes a scheduled poll tick, coalescing non-trailing if a fetch is already in flight. */
  private onPollTick(entry: CacheEntry<unknown>) {
    if (
      this.isServer ||
      this.isHidden() ||
      entry.evicted() ||
      entry.subscribers.size === 0 ||
      entry.isFetching()
    ) {
      return;
    }
    void this.fetch(entry);
  }

  /** Lazily resolves and connects every disconnected Change Channel (browser-only). */
  private connectChannels() {
    for (const runtime of this.channelRuntimes) {
      if (runtime.session || this.destroyed || this.isServer) continue;
      const resolved = this.resolveSetup(runtime.def);
      const session = {};
      runtime.session = session;
      const isActive = () => runtime.session === session && !this.destroyed && !this.isServer;
      const ctx: ChannelEventContext = {
        invalidate: (...tags) => {
          if (!isActive() || tags.length === 0) return;
          this.enqueueChannelTags(runtime, resolved.coalesceMs, tags);
        },
        setQueryData: bindSetQueryData(this, isActive),
      };
      const controls: ChannelControls<unknown> = {
        emit: (event) => {
          if (!isActive()) return;
          untracked(() => resolved.onEvent(event, ctx));
        },
        reconnect: () => {
          if (!isActive()) return;
          this.enqueueChannelReconnect(runtime, resolved);
        },
      };
      let cleanup: void | (() => void);
      try {
        cleanup = this.channelInterceptor
          ? this.channelInterceptor.connect(runtime.def, controls)
          : resolved.connect(controls);
      } catch (err) {
        if (runtime.session === session) {
          runtime.session = undefined;
          this.clearChannelCoalesce(runtime);
        }
        throw err;
      }
      if (runtime.session !== session) {
        if (typeof cleanup === 'function') cleanup();
        if (this.activeSubscriberCount === 0) return;
        continue;
      }
      runtime.cleanup = typeof cleanup === 'function' ? cleanup : undefined;
    }
  }

  /** Disconnects every active Change Channel, cancels pending coalescing timers, and invokes cleanups. */
  private disconnectChannels() {
    const cleanups: (() => void)[] = [];
    for (const runtime of this.channelRuntimes) {
      this.clearChannelCoalesce(runtime);
      runtime.session = undefined;
      if (runtime.cleanup) {
        cleanups.push(runtime.cleanup);
        runtime.cleanup = undefined;
      }
    }
    const errors: unknown[] = [];
    for (const cleanup of cleanups) {
      try {
        cleanup();
      } catch (err) {
        errors.push(err);
      }
    }
    if (errors.length === 1) throw errors[0];
    if (errors.length > 1) throw new AggregateError(errors, 'Channel cleanup failed');
  }

  private enqueueChannelTags(runtime: ChannelRuntime, coalesceMs: number, tags: readonly Tag[]) {
    if (coalesceMs === 0) {
      this.invalidateTags(tags);
      return;
    }
    for (const tag of tags) runtime.pendingTags.add(tag);
    this.scheduleChannelFlush(runtime, coalesceMs);
  }

  private enqueueChannelReconnect(runtime: ChannelRuntime, resolved: ResolvedChannel) {
    const { reconnectTags, coalesceMs } = resolved;
    if (reconnectTags !== undefined) {
      if (reconnectTags.length > 0) this.enqueueChannelTags(runtime, coalesceMs, reconnectTags);
      return;
    }
    if (coalesceMs === 0) {
      this.invalidateAllEntries();
      return;
    }
    runtime.invalidateAll = true;
    this.scheduleChannelFlush(runtime, coalesceMs);
  }

  private scheduleChannelFlush(runtime: ChannelRuntime, coalesceMs: number) {
    if (runtime.coalesceTimer !== undefined) return;
    const session = runtime.session;
    runtime.coalesceTimer = setTimeout(() => {
      runtime.coalesceTimer = undefined;
      if (runtime.session !== session || this.destroyed || this.isServer) return;
      this.flushChannel(runtime);
    }, coalesceMs);
  }

  private flushChannel(runtime: ChannelRuntime) {
    const invalidateAll = runtime.invalidateAll;
    const tags = invalidateAll ? [] : [...runtime.pendingTags];
    runtime.invalidateAll = false;
    runtime.pendingTags.clear();
    if (invalidateAll) {
      this.invalidateAllEntries();
    } else if (tags.length > 0) {
      this.invalidateTags(tags);
    }
  }

  private clearChannelCoalesce(runtime: ChannelRuntime) {
    if (runtime.coalesceTimer !== undefined) {
      clearTimeout(runtime.coalesceTimer);
      runtime.coalesceTimer = undefined;
    }
    runtime.invalidateAll = false;
    runtime.pendingTags.clear();
  }
}

/**
 * Creates a typed `setQueryData` dispatcher bound to `engine` (shared by `injectGyro()` and
 * `ChannelEventContext`), disambiguating 2-arg zero-arg calls from 3-arg parameterized calls.
 */
export function bindSetQueryData(
  engine: QueryEngine,
  isActive?: () => boolean,
): ChannelEventContext['setQueryData'] {
  function setQueryData<TData>(
    def: QueryDefinition<void, TData>,
    updater: QueryDataUpdater<NoInfer<TData>>,
  ): void;
  function setQueryData<TArgs, TData>(
    def: QueryDefinition<TArgs, TData>,
    args: NoInfer<TArgs>,
    updater: QueryDataUpdater<NoInfer<TData>>,
  ): void;
  function setQueryData<TArgs, TData>(
    def: QueryDefinition<TArgs, TData>,
    ...rest: [QueryDataUpdater<TData>] | [TArgs, QueryDataUpdater<TData>]
  ): void {
    if (isActive && !isActive()) return;
    if (rest.length === 1) {
      // Safe: the 2-arg overload is for zero-arg queries (`TArgs = void`), so `rest[0]` is the updater.
      engine.setQueryData(def, undefined as TArgs, rest[0]);
    } else {
      engine.setQueryData(def, rest[0], rest[1]);
    }
  }
  return setQueryData;
}

/** Resolves a subscriber's effective poll interval: `undefined` inherits the definition default; `false` or invalid numbers disable. */
function resolveSubscriberPollInterval(
  entryDefault: number | undefined,
  override: PollIntervalInput,
): number | undefined {
  return override === undefined ? entryDefault : normalizePollInterval(override);
}

/**
 * Serializes JSON-like args to a stable key: object keys sorted, `undefined` fields dropped.
 * A zero-arg query's `undefined` args give the empty key.
 * Internal: shared with `ng-gyro/testing` for args matching.
 */
export function ɵcanonicalArgsKey(args: unknown): string {
  return (
    JSON.stringify(args, (_key, value: unknown) =>
      typeof value === 'object' && value !== null && !Array.isArray(value)
        ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)))
        : value,
    ) ?? ''
  );
}
