import { isPlatformServer } from '@angular/common';
import {
  computed,
  DestroyRef,
  DOCUMENT,
  EnvironmentInjector,
  ErrorHandler,
  inject,
  Injectable,
  PLATFORM_ID,
  runInInjectionContext,
  signal,
  untracked,
} from '@angular/core';
import type { ResolvedAction } from './action';
import {
  type AffectedEntries,
  CacheEntry,
  type CacheUpdate,
  holdsSameItems,
  toCacheUpdate,
} from './cache-entry';
import type {
  ChannelControls,
  ChannelDefinition,
  ChannelEventContext,
  ResolvedChannel,
} from './channel';
import { GYRO_CONFIG } from './config-token';
import type { GyroCache } from './gyro-cache';
import { ɵGYRO_CHANNEL_INTERCEPTOR, ɵGYRO_HANDLER_INTERCEPTOR } from './interceptor';
import type { OptimisticContext, ResolvedMutation } from './mutation';
import type { CacheableDefinition } from './paginated-query';
import {
  normalizePollInterval,
  type PollIntervalInput,
  type QueryContext,
  type QueryDefinition,
} from './query';
import { bothTagForms, type Tag, type TypedTag } from './tag';

/** A mutation or an action definition; an action is a mutation without its cache hooks. */
export interface WriteDefinition<TArgs, TData> {
  readonly setup: () => ResolvedAction<TArgs, TData> & Partial<ResolvedMutation<TArgs, TData>>;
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
 * Internal; components reach it only through `injectQuery`, `injectPaginatedQuery`, `injectMutation`, `injectAction` and `injectGyro`.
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
  /** Monotonic generation bumped on `reset()`, so refs detach. */
  readonly epoch = this._epoch.asReadonly();
  /**
   * Each query definition's entries, by args key, paginated or not. Keyed by the definition object
   * itself, a definition's identity being its module export.
   */
  private readonly definitions = new Map<object, Map<string, CacheEntry<unknown>>>();
  /** Resolved Setup Factory results for queries, mutations, actions, and channels, cached once per root injector. */
  private readonly setups = new Map<object, unknown>();
  /** Controllers for in-flight mutations and actions, aborted only by `reset()`. */
  private readonly activeWrites = new Set<AbortController>();
  /**
   * The updates of every unsettled mutation, oldest first. Kept here and not on the entries, so an
   * entry created while a mutation is pending shows its change too.
   */
  private readonly pendingUpdates = signal<readonly CacheUpdate[]>([]);
  /**
   * Tag to the entries that carry it, filled as entries are created, for invalidation and updates
   * to resolve. An invalidation-only tag is a key of its own, which `update` never looks up.
   */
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
        clearTimeout(entry.pollTimer);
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
  entryFor<TArgs, TData>(def: CacheableDefinition<TArgs, TData>, args: TArgs): CacheEntry<TData> {
    const query = this.resolveSetup(def);
    const entries = this.definitions.get(def) ?? new Map<string, CacheEntry<unknown>>();
    this.definitions.set(def, entries);
    const key = ɵcanonicalArgsKey(args);
    // Safe: entries stored under `def` carry `def`'s `TData`.
    const existing = entries.get(key) as CacheEntry<TData> | undefined;
    if (existing) {
      this.idle.delete(existing);
      return existing;
    }

    const interceptor = this.interceptor;
    // Safe: the entry passes a Page beside the signal whenever it has `pageRules`.
    const handler = query.handler as (args: TArgs, ctx: QueryContext) => Promise<unknown>;
    const run = (ctx: QueryContext) =>
      interceptor ? interceptor.execute(def, args, ctx) : handler(args, ctx);
    const tags = query.tags(args);
    const targets: readonly unknown[] = [def, ...tags];
    const entry = new CacheEntry<TData>(
      args,
      run,
      tags,
      query.pollIntervalMs,
      () => entries.delete(key),
      // Compared by item, so an update of other entries neither runs this one's again nor re-renders it.
      computed(() => this.pendingUpdates().filter(({ target }) => targets.includes(target)), {
        equal: holdsSameItems,
      }),
      this.reportError,
      'items' in query ? query : undefined,
    );
    entries.set(key, entry);
    // Created while these mutations are pending: its first load may read the server too early.
    for (const { affected } of untracked(entry.pendingUpdates)) affected?.add(entry);
    for (const tag of entry.tags) {
      const tagged = this.tagIndex.get(tag) ?? new Set();
      this.tagIndex.set(tag, tagged.add(entry));
    }
    return entry;
  }

  /**
   * Subscribes to the entry with an optional per-subscriber `pollIntervalMs` override.
   * Fetches unless it already holds fresh data or a refresh is running, so concurrent subscribers
   * share one request. A next page is no refresh, so one that is running gets a Trailing Refetch.
   * Never fetches on the server platform.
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
      if (this.isServer || (entry.isFetching() && !entry.loadsNextPage)) return;
      if (entry.status() === 'success' && !entry.stale) {
        this.schedulePoll(entry);
        return;
      }
      this.invalidateEntry(entry);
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
   * Loads the next page of a paginated entry, once the running refresh ends if there is one. Does
   * nothing when there is none, which is always so on the server platform, or while a next page is
   * already loading or waiting.
   */
  loadMore(entry: CacheEntry<unknown>): void {
    // Untracked: loading reads and writes entry signals, and must not leak into a caller's reactive context.
    untracked(() => {
      if (!entry.hasMore() || entry.isLoadingMore()) return;
      entry.isLoadingMore.set(true);
      entry.loadMoreError.set(undefined);
      if (!entry.isFetching()) void this.fetch(entry);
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
   * Resolves all entries carrying any of `tags`, as invalidation only or not, in one deduped pass
   * and invalidates each once, along with the entries already in `matched`.
   * No-op on the server platform.
   */
  invalidateTags(tags: readonly Tag[], matched = new Set<CacheEntry<unknown>>()): void {
    for (const tag of tags.flatMap(bothTagForms)) {
      for (const entry of this.entriesOf(tag)) matched.add(entry);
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
    for (const entries of this.definitions.values()) {
      for (const entry of entries.values()) {
        this.invalidateEntry(entry);
      }
    }
  }

  /**
   * Applies `fn` to every cached entry of a query definition or carrying a Typed Tag, as
   * `GyroCache.update` describes. It runs on all of them before any is written, so a throw leaves
   * no change behind.
   */
  update<TArgs, TData>(
    target: QueryDefinition<TArgs, TData> | TypedTag<TData>,
    fn: (data: TData, args: TArgs) => TData,
  ): void {
    // Untracked: reading and writing entry signals must not leak into a caller's reactive context.
    untracked(() => {
      const update = toCacheUpdate(target, fn);
      const commits = this.entriesOf(target).map((entry) => entry.prepareUpdate(update));
      for (const commit of commits) commit();
    });
  }

  /**
   * The server data cached for `(def, args)`, or `undefined`, with pending updates on top when
   * `includePending`. Leaves the cache as it was: no Setup Factory run, no entry, no fetch, and the
   * same idle order.
   */
  getQueryData<TArgs, TData>(
    def: QueryDefinition<TArgs, TData>,
    args: TArgs,
    includePending = false,
  ): TData | undefined {
    const entry = this.definitions.get(def)?.get(ɵcanonicalArgsKey(args));
    // Untracked: a one-off read must not subscribe a caller's reactive context to the entry.
    // Safe: entries stored under `def` carry `def`'s `TData`.
    return untracked(() => (includePending ? entry?.data() : entry?.serverData())) as
      TData | undefined;
  }

  /**
   * Writes `value` as the data for `(def, args)`, without fetching or re-running `query.schema`.
   * Creates the entry when it is not cached (idle, so subject to `maxIdleEntries`), clears `stale`
   * and `error`, sets `status` to `'success'`, and restarts any active poll countdown. A running
   * fetch and its queued Trailing Refetch carry on, and `value` replaces that fetch's result.
   */
  setQueryData<TArgs, TData>(def: QueryDefinition<TArgs, TData>, args: TArgs, value: TData): void {
    // Untracked: reading and writing entry signals must not leak into a caller's reactive context.
    untracked(() => {
      const entry = this.entryFor(def, args);
      entry.write(value);
      if (entry.subscribers.size > 0) {
        this.schedulePoll(entry);
      } else {
        this.release(entry);
      }
    });
  }

  /**
   * Runs a mutation or an action: the `optimistic` hook, then the handler. Its Setup Factory runs
   * once per root injector on first use, and its `AbortController` is tracked for `reset()`.
   * Before the returned promise settles, a mutation's updates leave the pending list and the
   * refetches start, without being awaited; neither happens once `reset()` has aborted the call.
   * An action declares no hook and no tags, so it never touches a Cache Entry.
   */
  async runWrite<TArgs, TData>(def: WriteDefinition<TArgs, TData>, args: TArgs): Promise<TData> {
    const { optimistic, handler, invalidates } = this.resolveSetup(def);
    const controller = new AbortController();
    const { signal } = controller;
    const affected: AffectedEntries = new Set();
    let sent = false;
    let confirmed = false;
    let tags: readonly Tag[] = [];
    this.activeWrites.add(controller);
    const ctx: OptimisticContext = {
      update: <TEntryArgs, TEntryData>(
        target: QueryDefinition<TEntryArgs, TEntryData> | TypedTag<TEntryData>,
        fn: (data: TEntryData, args: TEntryArgs) => TEntryData,
      ) => {
        // Not active: the hook threw, or reset the cache itself.
        if (sent || !this.activeWrites.has(controller)) {
          throw new Error('update() called after the optimistic hook');
        }
        const update = toCacheUpdate(target, fn, affected);
        // Run on every entry before it is added, so a throw leaves no change behind.
        for (const entry of this.entriesOf(target)) update(entry.data(), entry);
        this.pendingUpdates.update((updates) => [...updates, update]);
      },
      // Safe: only the zero-arg overload omits `args`, and its args are `void`.
      getQueryData: <TEntryArgs, TEntryData>(
        query: QueryDefinition<TEntryArgs, TEntryData>,
        entryArgs?: TEntryArgs,
      ) => this.getQueryData(query, entryArgs as TEntryArgs, true),
    };
    try {
      // Untracked: the hook's signal reads and writes must not leak into a caller's reactive context.
      untracked(() => optimistic?.(args, ctx));
      sent = true;
      const result = this.interceptor
        ? // Safe: the interceptor returns `TData` for `def`, bypassing the real handler and schema.
          ((await this.interceptor.execute(def, args, { signal })) as TData)
        : await handler(args, { signal });
      if (invalidates && !signal.aborted) tags = invalidates(args, result);
      confirmed = true;
      return result;
    } finally {
      this.activeWrites.delete(controller);
      // One synchronous step, so no read sees the updates neither pending nor confirmed. After a
      // `reset()` the list no longer holds them and their entries are evicted, so it does nothing.
      untracked(() => {
        const confirms = this.pendingUpdates()
          .filter((update) => update.affected === affected)
          .flatMap((update) =>
            this.entriesOf(update.target).map((entry) => {
              // Read while the update is still pending, so an entry it changes counts as affected
              // even if nothing showed it.
              entry.data();
              // Still in its first load, which may have read the server before the mutation's work.
              if (entry.isFetching() && entry.serverData() === undefined) affected.add(entry);
              return () => entry.confirm(update);
            }),
          );
        this.pendingUpdates.update((all) => all.filter((update) => update.affected !== affected));
        if (!sent) return;
        if (confirmed) for (const confirm of confirms) confirm();
        this.invalidateTags(tags, affected);
      });
    }
  }

  /**
   * Drops every cached entry and pending update, clears the Tag Index and idle set, bumps the
   * monotonic epoch, disconnects every active Change Channel (cancelling pending coalescing
   * timers), and aborts every in-flight query fetch and write. Safe when empty or on the server
   * platform.
   */
  reset(): void {
    const controllers: AbortController[] = [...this.activeWrites];
    this.activeWrites.clear();
    // Untracked: resetting writes entry and epoch signals and must not leak into a caller's reactive context.
    untracked(() => {
      this._epoch.update((n) => n + 1);
      this.pendingUpdates.set([]);
      for (const entries of this.definitions.values()) {
        for (const entry of entries.values()) {
          clearTimeout(entry.pollTimer);
          if (entry.controller) {
            controllers.push(entry.controller);
            entry.controller = undefined;
          }
          entry.subscribers.clear();
          entry.evicted.set(true);
        }
        entries.clear();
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
   * the entry, as `release` does, and drops a next page still waiting. A running fetch carries on
   * either way, until its entry is evicted.
   */
  unsubscribe(entry: CacheEntry<unknown>, subscriber: object): void {
    // Untracked: rescheduling reads entry signals and must not leak into a caller's reactive context.
    untracked(() => {
      if (!entry.subscribers.delete(subscriber)) return;
      this.activeSubscriberCount--;
      if (entry.subscribers.size === 0) {
        this.pollingEntries.delete(entry);
        clearTimeout(entry.pollTimer);
        if (!entry.loadsNextPage) entry.isLoadingMore.set(false);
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
   * flagged evicted for any ref that looked it up but has not subscribed yet. It needs no poll
   * cleanup, as its last subscriber leaving stopped that.
   */
  private evict(entry: CacheEntry<unknown>) {
    this.idle.delete(entry);
    entry.removeFromDefinition();
    entry.evicted.set(true);
    for (const tag of entry.tags) {
      const tagged = this.tagIndex.get(tag);
      tagged?.delete(entry);
      if (tagged?.size === 0) this.tagIndex.delete(tag);
    }
  }

  /** Every cached entry of a query definition or carrying a Typed Tag. */
  private entriesOf(target: CacheUpdate['target']): CacheEntry<unknown>[] {
    const entries =
      typeof target === 'string'
        ? this.tagIndex.get(target)
        : this.definitions.get(target)?.values();
    return [...(entries ?? [])];
  }

  /**
   * Runs any definition's Setup Factory once in this root injector and caches the result. Runs it
   * outside any caller's reactive context, so it may `inject()` and its signal reads track nothing.
   */
  private resolveSetup<T>(def: { readonly setup: () => T }): T {
    // Safe: `setups` only stores the result returned by `def.setup()`.
    let setup = this.setups.get(def) as T | undefined;
    if (!setup) {
      setup = untracked(() => runInInjectionContext(this.injector, def.setup));
      this.setups.set(def, setup);
    }
    return setup;
  }

  /**
   * Runs one load for the entry and never rejects: the next page of a paginated list if one is
   * waiting, which leaves staleness and the poll countdown alone, otherwise a refresh. If the entry
   * was evicted before settlement, the result or error is discarded completely. Otherwise the
   * settlement lands in the entry, whatever subscribers moved on to meanwhile, and what was queued
   * mid-fetch follows: a waiting next page first, then the `pendingRefetch`, whose refresh covers that
   * page too. With no subscribers left, a `pendingRefetch` marks the entry `stale` instead.
   */
  private async fetch(entry: CacheEntry<unknown>) {
    clearTimeout(entry.pollTimer);
    const more = (entry.loadsNextPage = entry.isLoadingMore());
    if (!more) entry.stale = entry.pendingRefetch = false;
    entry.isFetching.set(true);
    const controller = new AbortController();
    entry.controller = controller;
    try {
      const data = await entry.load(controller.signal);
      if (entry.evicted()) return;
      entry.land(data);
    } catch (error) {
      if (entry.evicted()) return;
      entry.fail(error);
    }
    entry.controller = undefined;
    if (!more) entry.lastSettledAt = Date.now();
    if (more || !entry.hasMore()) entry.isLoadingMore.set(false);
    if (entry.subscribers.size > 0 && (entry.isLoadingMore() || entry.pendingRefetch)) {
      void this.fetch(entry);
      return;
    }
    if (entry.pendingRefetch) entry.stale = true;
    entry.isFetching.set(false);
    this.schedulePoll(entry);
  }

  /**
   * Hands an error no ref shows to Angular's `ErrorHandler`: one thrown by an update that ran again
   * on newer data. In a microtask, so a handler that throws, writes signals or resets the cache
   * cannot disturb the settlement or the read it came from.
   */
  private readonly reportError = (error: unknown) =>
    // Looked up here, not injected: an app's `ErrorHandler` may itself depend on this engine.
    queueMicrotask(() => this.injector.get(ErrorHandler).handleError(error));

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
          clearTimeout(entry.pollTimer);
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
   * The tick checks nothing: a fetch starting, the last subscriber leaving, the tab hiding, a
   * reset and the app's destruction all clear the timer.
   */
  private schedulePoll(entry: CacheEntry<unknown>) {
    clearTimeout(entry.pollTimer);
    const interval = this.effectivePollInterval(entry);
    if (
      interval === undefined ||
      this.isServer ||
      this.destroyed ||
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
    entry.pollTimer = setTimeout(() => void this.fetch(entry), remaining);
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
        ...bindCache(this, isActive),
        invalidate: (...tags) => {
          if (!isActive() || tags.length === 0) return;
          this.enqueueChannelTags(runtime, resolved.coalesceMs, tags);
        },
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
 * The direct cache operations on `engine`, shared by `injectGyro()` and `ChannelEventContext`.
 * Changes do nothing while `isActive` returns false.
 */
export function bindCache(engine: QueryEngine, isActive: () => boolean = () => true): GyroCache {
  return {
    update: <TArgs, TData>(
      target: QueryDefinition<TArgs, TData> | TypedTag<TData>,
      fn: (data: TData, args: TArgs) => TData,
    ) => {
      if (isActive()) engine.update(target, fn);
    },
    // Safe: only the zero-arg overload omits `args`, and its args are `void`.
    getQueryData: <TArgs, TData>(def: QueryDefinition<TArgs, TData>, args?: TArgs) =>
      engine.getQueryData(def, args as TArgs),
    setQueryData: <TArgs, TData>(
      def: QueryDefinition<TArgs, TData>,
      ...rest: [TData] | [TArgs, TData]
    ) => {
      if (!isActive()) return;
      // Safe: only the zero-arg overload omits `args`, and its args are `void`.
      const [args, value] = rest.length === 1 ? [undefined as TArgs, rest[0]] : rest;
      engine.setQueryData(def, args, value);
    },
  };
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
