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
  private updatesSinceFetch: ConfirmedUpdate<TData | undefined>[] = [];

  /**
   * @param args the args this entry was created for
   * @param run the definition's handler bound to this entry's args
   * @param tags the tags resolved from this entry's args
   * @param pollIntervalMs normalized positive finite default polling interval, or `undefined` when disabled
   * @param removeFromDefinition drops this entry from its definition's entries, on eviction
   */
  constructor(
    readonly args: unknown,
    readonly run: (ctx: QueryContext) => Promise<TData>,
    readonly tags: readonly Tag[],
    readonly pollIntervalMs: number | undefined,
    readonly removeFromDefinition: () => void,
  ) {}

  /**
   * Shows `value` at once as fresh, successful data. If a fetch is running, `value` also replaces
   * its result when it lands.
   */
  write(value: TData): void {
    if (this.isFetching()) this.updatesSinceFetch.push(() => value);
    this.serverData.set(value);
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
  prepareUpdate(update: ConfirmedUpdate<TData>): () => void {
    const reapply = (data: TData | undefined) => applyToData(data, update);
    const next = reapply(this.serverData());
    return () => {
      if (this.isFetching()) this.updatesSinceFetch.push(reapply);
      this.serverData.set(next);
    };
  }

  /**
   * Stores the running fetch's result, with the confirmed updates made since it started on top.
   * An update that throws on that result is skipped. Returns the errors thrown, for the caller to report.
   */
  land(data: TData): unknown[] {
    const errors: unknown[] = [];
    let current: TData | undefined = data;
    for (const update of this.updatesSinceFetch) {
      try {
        current = update(current);
      } catch (error) {
        errors.push(error);
      }
    }
    this.serverData.set(current);
    this.updatesSinceFetch = [];
    this.error.set(undefined);
    this.status.set('success');
    return errors;
  }

  /** Reports the running fetch's error. Data already shown stays, updates made since it started included. */
  fail(error: unknown): void {
    this.updatesSinceFetch = [];
    this.error.set(error);
    this.status.set('error');
  }
}

/** Runs `update` on `data`, keeping the old reference when nothing changed. Missing data stays missing. */
function applyToData<TData>(
  data: TData | undefined,
  update: ConfirmedUpdate<TData>,
): TData | undefined {
  if (data === undefined) return data;
  const next = update(data);
  return holdsSameItems(data, next) ? data : next;
}

/** True for two arrays of the same length whose items are all the same references. */
function holdsSameItems(a: unknown, b: unknown): boolean {
  return (
    Array.isArray(a) &&
    Array.isArray(b) &&
    a.length === b.length &&
    a.every((item, index) => Object.is(item, b[index]))
  );
}
