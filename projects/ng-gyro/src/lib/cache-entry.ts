import { computed, type Signal, signal, untracked } from '@angular/core';
import type { AnyPageRules, CacheableDefinition, PageContext } from './paginated-query';
import type { QueryContext, QueryStatus } from './query';
import type { Tag } from './tag';

/** The entries a mutation call refetches once it settles. The set also identifies the call. */
export type AffectedEntries = Set<CacheEntry<unknown>>;

/** A change to one entry's data, `undefined` while it has none. It can run more than once. */
type EntryUpdate = ((data: unknown, entry: CacheEntry<unknown>) => unknown) & {
  /** Set on a mutation's update only, the same for every update of one call. */
  readonly affected?: AffectedEntries;
};

/** A Cache Update, runnable on each entry of its `target`. Built by `toCacheUpdate`. */
export type CacheUpdate = EntryUpdate & {
  /** The query definition, paginated or not, or Typed Tag whose entries it changes. */
  readonly target: CacheableDefinition<never, unknown> | Tag;
};

/** Where a paginated list stands. It comes from server results only, so a Cache Update never changes it. */
interface Paging {
  /** How many pages the list is made of, which is how many a refresh asks for. */
  readonly pageCount: number;
  /** The Page to load next, or `undefined` or `null` once the list has ended. */
  readonly nextPage: unknown;
  readonly lastResult: unknown;
}

/**
 * The shared record behind every ref to one definition and args. It holds the server's data and
 * owns the rules for changing it; the engine decides when to fetch, poll and evict.
 */
export class CacheEntry<TData> {
  /** The authoritative data: the last successful fetch or `write`, with later confirmed updates applied. */
  readonly serverData = signal<TData | undefined>(undefined);
  /** The data a query shows: `serverData` with the pending updates on top, oldest first. */
  readonly data = computed(() => {
    const data = this.serverData();
    const updates = this.pendingUpdates();
    // Untracked: an update is the app's code, and its signal reads and writes are not this computed's.
    return untracked(() => this.applyAll(data, updates));
  });
  readonly error = signal<unknown>(undefined);
  readonly status = signal<QueryStatus>('pending');
  /** True while a load runs: a refresh, or a next page. */
  readonly isFetching = signal(false);
  /** Where a paginated query's list stands, `undefined` until its first page has loaded. */
  readonly paging = signal<Paging | undefined>(undefined);
  /** True while a paginated query's next page loads, or waits for the running refresh to end. */
  readonly isLoadingMore = signal(false);
  /** Why a paginated query's last next page failed, until one is asked for again or a refresh succeeds. */
  readonly loadMoreError = signal<unknown>(undefined);
  /** Whether the running load is for the next page, and not a refresh. Of no meaning between loads. */
  loadsNextPage = false;
  /** Set once the entry leaves the cache, so a ref still holding it looks its args up afresh. */
  readonly evicted = signal(false);
  /** Active subscribers mapped to their effective positive finite poll interval, or `undefined` when not polling. */
  readonly subscribers = new Map<object, number | undefined>();
  /** Set when invalidated while unsubscribed; cleared by the next refresh start or `write`. */
  stale = false;
  /** Collapses invalidations arriving mid-fetch into at most one Trailing Refetch on settlement. Cleared as the next refresh starts. */
  pendingRefetch = false;
  /** The controller whose `signal` the in-flight fetch's handler holds; unset once it settles. */
  controller: AbortController | undefined;
  /**
   * Timestamp (`Date.now()`) of the last refresh settlement (success or error) or `write`, for
   * fixed-delay polling. A next page does not change it.
   */
  lastSettledAt: number | undefined;
  /** Handle of the last fixed-delay poll timer, cancelled on fetch start, zero subscribers, a hidden tab, reset, or the app's destruction. */
  pollTimer: ReturnType<typeof setTimeout> | undefined;
  /** Where the list of the running load stands, for `paging` once it lands. */
  private loadedPaging: Paging | undefined;
  /** The confirmed updates made since the running fetch started, oldest first, to apply to its result. */
  private updatesSinceFetch: EntryUpdate[] = [];

  /**
   * @param args the args this entry was created for
   * @param run the definition's handler bound to this entry's args. A paginated query's needs a Page
   * @param tags the tags resolved from this entry's args
   * @param pollIntervalMs normalized positive finite default polling interval, or `undefined` when disabled
   * @param removeFromDefinition drops this entry from its definition's entries, on eviction
   * @param pendingUpdates the pending updates that target this entry, oldest first
   * @param reportError receives each error thrown by an update that is skipped because of it
   * @param pageRules how pages make this entry's list, on a paginated query only
   */
  constructor(
    readonly args: unknown,
    private readonly run: (ctx: QueryContext | PageContext<unknown>) => Promise<unknown>,
    readonly tags: readonly Tag[],
    readonly pollIntervalMs: number | undefined,
    readonly removeFromDefinition: () => void,
    readonly pendingUpdates: Signal<readonly CacheUpdate[]>,
    private readonly reportError: (error: unknown) => void,
    private readonly pageRules?: AnyPageRules,
  ) {}

  /** Whether a paginated list has a next page to load. False until its first page has loaded. */
  hasMore(): boolean {
    return this.paging()?.nextPage != null;
  }

  /**
   * Fetches the next page of a paginated list when `loadsNextPage`, otherwise the data afresh.
   * Resolves what `land` takes and shows nothing itself.
   */
  load(signal: AbortSignal): Promise<unknown> {
    return this.pageRules ? this.loadPages(this.pageRules, signal) : this.run({ signal });
  }

  /**
   * Shows `value` at once as fresh, successful data. If a fetch is running, `value` also replaces
   * its result when it lands.
   */
  write(value: TData): void {
    this.change(value, () => value);
    this.stale = false;
    this.error.set(undefined);
    this.status.set('success');
    this.lastSettledAt = Date.now();
  }

  /**
   * Runs `update` on the current data and returns the function that shows the result, so a caller
   * can prepare several entries before changing any. Changes data only. If a fetch is running,
   * `update` also runs on its result when it lands. Missing data is left missing.
   */
  prepareUpdate(update: EntryUpdate): () => void {
    // Safe: an entry only gets updates that target it, and those return its `TData`.
    const next = update(this.serverData(), this) as TData | undefined;
    return () => this.change(next, update);
  }

  /**
   * Makes a mutation's update part of the server data. If a fetch is running, `update` also runs
   * on its result. A run that throws is skipped.
   */
  confirm(update: EntryUpdate): void {
    this.change(this.applyAll(this.serverData(), [update]), update);
  }

  /**
   * Shows the data of the running fetch, all its pages at once, with the confirmed updates made since
   * it started on top. An update that throws on that data is skipped. If a mutation's update changed
   * it, a Trailing Refetch replaces that guess. A next page leaves `status` and `error` as they were.
   */
  land(data: TData): void {
    // Read for the reason `change` gives.
    this.data();
    this.paging.set(this.loadedPaging);
    this.serverData.set(this.applyAll(data, this.updatesSinceFetch));
    if (this.updatesSinceFetch.some(({ affected }) => affected?.has(this))) {
      this.pendingRefetch = true;
    }
    this.updatesSinceFetch = [];
    if (this.loadsNextPage) return;
    this.loadMoreError.set(undefined);
    this.error.set(undefined);
    this.status.set('success');
  }

  /**
   * Shows the running fetch's error: a next page's in `loadMoreError` alone, a refresh's in `error`
   * and `status`. Data already shown stays, updates made since it started included.
   */
  fail(error: unknown): void {
    this.updatesSinceFetch = [];
    if (this.loadsNextPage) {
      this.loadMoreError.set(error);
      return;
    }
    this.error.set(error);
    this.status.set('error');
  }

  /**
   * The list with its next page added, or refreshed: as many pages as it has, asked for one at a
   * time from the first, each Page worked out from the result before it. Stops early where the list
   * now ends, or once the entry is evicted.
   */
  private async loadPages(
    { firstPage, items, nextPage, itemId }: AnyPageRules,
    signal: AbortSignal,
  ) {
    const shown = this.paging();
    let list: readonly unknown[] = [];
    let paging: Paging = { pageCount: 0, nextPage: firstPage, lastResult: undefined };
    if (shown && this.loadsNextPage) {
      // Safe: a paginated query caches a list, and has loaded one when it has a next page.
      list = this.serverData() as readonly unknown[];
      paging = shown;
    }
    do {
      const page = paging.nextPage;
      const lastResult = await this.run({ signal, page });
      list = [...list, ...items(lastResult)];
      paging = {
        pageCount: paging.pageCount + 1,
        nextPage: nextPage(lastResult, page),
        lastResult,
      };
      // A next page makes the list longer than it was, so it ends here at once.
    } while (
      paging.pageCount < (shown?.pageCount ?? 1) &&
      paging.nextPage != null &&
      !this.evicted()
    );
    this.loadedPaging = paging;
    const ids = new Set();
    // With an `itemId`, an item stays only if its id makes the set of ids grow.
    return list.filter((item) => !itemId || ids.size < ids.add(itemId(item)).size);
  }

  /** Shows `next`. If a fetch is running, `reapply` also runs on its result when it lands. */
  private change(next: TData | undefined, reapply: EntryUpdate) {
    // Read before it is replaced, so an entry a pending update changed joins its `affected` even if
    // nothing showed that data. Not for a mutation's update: the engine read it before settling.
    if (!reapply.affected) this.data();
    if (this.isFetching()) this.updatesSinceFetch.push(reapply);
    this.serverData.set(next);
  }

  /**
   * Runs `updates` on `data` in order, skipping and reporting each one that throws. The entry joins
   * the `affected` of each one that changes the data.
   */
  private applyAll(data: TData | undefined, updates: readonly EntryUpdate[]) {
    for (const update of updates) {
      const before = data;
      try {
        // Safe: an entry only gets updates that target it, and those return its `TData`.
        data = update(data, this) as TData | undefined;
      } catch (error) {
        this.reportError(error);
      }
      if (data !== before) update.affected?.add(this);
    }
    return data;
  }
}

/**
 * Builds the update that runs `fn` with an entry's data and args, keeping the old reference when
 * nothing changed. A Typed Tag's `fn` takes no args, so it gets none. Missing data stays missing.
 */
export function toCacheUpdate<TArgs, TData>(
  target: CacheUpdate['target'],
  fn: (data: TData, args: TArgs) => TData,
  affected?: AffectedEntries,
): CacheUpdate {
  // Each entry's last run, reused for the same data: another mutation's update that comes and goes
  // beside this one without changing the entry then leaves the shown reference as it was.
  const lastRuns = new WeakMap<CacheEntry<unknown>, { data: unknown; next: unknown }>();
  const update = (data: unknown, entry: CacheEntry<unknown>) => {
    if (data === undefined) return data;
    const last = lastRuns.get(entry);
    if (last && last.data === data) return last.next;
    const args = typeof target === 'string' ? undefined : entry.args;
    // Safe, both casts: `target`'s entries carry its data type, and the args they were created with.
    let next: unknown = fn(data as TData, args as TArgs);
    if (holdsSameItems(data, next)) next = data;
    lastRuns.set(entry, { data, next });
    return next;
  };
  return Object.assign(update, { target, affected });
}

/** True for two arrays of the same length whose items are all the same references. */
export function holdsSameItems(a: unknown, b: unknown): boolean {
  return (
    Array.isArray(a) &&
    Array.isArray(b) &&
    a.length === b.length &&
    a.every((item, index) => Object.is(item, b[index]))
  );
}
