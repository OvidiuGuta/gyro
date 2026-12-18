import { computed, Injectable, signal, untracked } from '@angular/core';
import type { QueryDefinition, QueryRef, QueryStatus } from './query';
import type { Tag } from './tag';

/** The shared record behind every ref to one definition, holding the server's data and the ref's signals. */
export class CacheEntry<TData> {
  /** The authoritative data from the last successful fetch. */
  readonly serverData = signal<TData | undefined>(undefined);
  /** Bumped on every write to `serverData`, so later writers can tell when it moved on. */
  serverVersion = 0;
  readonly error = signal<unknown>(undefined);
  readonly status = signal<QueryStatus>('pending');
  readonly isFetching = signal(false);
  subscribers = 0;

  readonly ref: QueryRef<TData> = {
    data: this.serverData.asReadonly(),
    error: this.error.asReadonly(),
    status: this.status.asReadonly(),
    isLoading: computed(() => this.isFetching() && this.serverData() === undefined),
    isFetching: this.isFetching.asReadonly(),
  };

  constructor(readonly tags: readonly Tag[]) {}
}

/**
 * Gyro's cache for one root injector: owns the Cache Entries and the Tag Index, and runs fetches.
 * Internal; components reach it only through `injectQuery`.
 */
@Injectable({ providedIn: 'root' })
export class QueryEngine {
  // Keyed by the definition object itself: a definition's identity is its module export.
  private readonly entries = new Map<QueryDefinition<void, unknown>, CacheEntry<unknown>>();
  /** Tag to the entries that carry it, filled as entries are created, for invalidation to resolve. */
  private readonly tagIndex = new Map<Tag, Set<CacheEntry<unknown>>>();

  /**
   * Subscribes to the definition's entry, creating it on first use. Fetches unless the entry already
   * holds data or a fetch is running, so concurrent subscribers share one request.
   */
  subscribe<TData>(def: QueryDefinition<void, TData>): CacheEntry<TData> {
    // Untracked: subscribing reads and writes entry signals, and must not leak into a caller's reactive context.
    return untracked(() => {
      const entry = this.entryFor(def);
      entry.subscribers++;
      if (entry.status() !== 'success' && !entry.isFetching()) void this.fetch(def, entry);
      return entry;
    });
  }

  /** Releases one subscription taken by `subscribe`. */
  unsubscribe(entry: CacheEntry<unknown>): void {
    entry.subscribers--;
  }

  private entryFor<TData>(def: QueryDefinition<void, TData>): CacheEntry<TData> {
    // Safe: every entry under `def` was created below from `def`, so it holds `def`'s data type.
    const existing = this.entries.get(def) as CacheEntry<TData> | undefined;
    if (existing) return existing;

    const entry = new CacheEntry<TData>(def.tags);
    this.entries.set(def, entry);
    for (const tag of entry.tags) {
      const tagged = this.tagIndex.get(tag) ?? new Set();
      this.tagIndex.set(tag, tagged.add(entry));
    }
    return entry;
  }

  /** Runs the handler once; its result or its failure lands in the entry. Never rejects. */
  private async fetch<TData>(def: QueryDefinition<void, TData>, entry: CacheEntry<TData>) {
    entry.isFetching.set(true);
    try {
      const data = await def.handler(undefined, { signal: new AbortController().signal });
      entry.serverData.set(data);
      entry.serverVersion++;
      entry.error.set(undefined);
      entry.status.set('success');
    } catch (error) {
      entry.error.set(error);
      entry.status.set('error');
    } finally {
      entry.isFetching.set(false);
    }
  }
}
