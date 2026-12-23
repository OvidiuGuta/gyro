import { signal } from '@angular/core';
import type { QueryContext, QueryStatus } from './query';
import type { Tag } from './tag';

/**
 * A change to data the server has confirmed. It can run more than once, so it must be pure.
 * Typed as a method, whose parameter TypeScript checks loosely, so the engine can still hold every
 * entry as a `CacheEntry<unknown>`. Safe: an entry only runs its updates on its own data.
 */
type ConfirmedUpdate<TData> = { apply(data: TData): TData }['apply'];

/**
 * The shared record behind every ref to one definition and args. It holds the server's data and
 * owns the rules for changing it; the engine decides when to fetch, poll and evict.
 */
export class CacheEntry<TData> {
  /** The authoritative data: the last successful fetch or `write`, with later confirmed updates applied. */
  readonly serverData = signal<TData | undefined>(undefined);
  readonly error = signal<unknown>(undefined);
  readonly status = signal<QueryStatus>('pending');
  readonly isFetching = signal(false);
  /** Set once the entry leaves the cache, so a ref still holding it looks its args up afresh. */
  readonly evicted = signal(false);
  /** Active subscribers mapped to their effective positive finite poll interval, or `undefined` when not polling. */
  readonly subscribers = new Map<object, number | undefined>();
  /** Set when invalidated while unsubscribed; cleared by the next fetch start or `write`. */
  stale = false;
  /** Collapses invalidations arriving mid-fetch into at most one Trailing Refetch on settlement. */
  pendingRefetch = false;
  /** The controller whose `signal` the in-flight fetch's handler holds; unset once it settles. */
  controller: AbortController | undefined;
  /** Timestamp (`Date.now()`) of the last fetch settlement (success or error) or `write`, for fixed-delay polling. */
  lastSettledAt: number | undefined;
  /** Pending fixed-delay poll timer handle, cleared on fetch start, zero subscribers, eviction, or reset. */
  pollTimer: ReturnType<typeof setTimeout> | undefined;
  /** The confirmed updates made since the running fetch started, oldest first, to apply to its result. */
  private updatesSinceFetch: ConfirmedUpdate<TData>[] = [];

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

  /**
   * Shows `value` at once as fresh, successful data. While a fetch runs, `reapply` is kept and
   * runs on that fetch's result when it lands; by default the result is replaced by `value`.
   */
  write(value: TData, reapply: ConfirmedUpdate<TData> = () => value): void {
    if (this.isFetching()) this.updatesSinceFetch.push(reapply);
    this.serverData.set(value);
    this.stale = false;
    this.error.set(undefined);
    this.status.set('success');
    this.lastSettledAt = Date.now();
  }

  /** Stores the running fetch's result, with the confirmed updates made since it started on top. */
  land(data: TData): void {
    this.serverData.set(this.updatesSinceFetch.reduce((current, update) => update(current), data));
    this.updatesSinceFetch = [];
    this.error.set(undefined);
    this.status.set('success');
  }

  /** Reports the running fetch's error. Data already shown stays, updates made since it started included. */
  fail(error: unknown): void {
    this.updatesSinceFetch = [];
    this.error.set(error);
    this.status.set('error');
  }
}
