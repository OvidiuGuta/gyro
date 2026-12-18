import { Injectable, signal, untracked } from '@angular/core';
import type { QueryContext, QueryDefinition, QueryStatus } from './query';
import type { Tag } from './tag';

/** The shared record behind every ref to one definition and args, holding the server's data. */
export class CacheEntry<TData> {
  /** The authoritative data from the last successful fetch. */
  readonly serverData = signal<TData | undefined>(undefined);
  /** Bumped on every write to `serverData`, so later writers can tell when it moved on. */
  serverVersion = 0;
  readonly error = signal<unknown>(undefined);
  readonly status = signal<QueryStatus>('pending');
  readonly isFetching = signal(false);
  subscribers = 0;

  /**
   * @param run the definition's handler bound to this entry's args
   * @param tags the tags resolved from this entry's args
   */
  constructor(
    readonly run: (ctx: QueryContext) => Promise<TData>,
    readonly tags: readonly Tag[],
  ) {}
}

/**
 * Gyro's cache for one root injector: owns the Cache Entries and the Tag Index, and runs fetches.
 * Internal; components reach it only through `injectQuery`.
 */
@Injectable({ providedIn: 'root' })
export class QueryEngine {
  // Keyed by the definition object itself, a definition's identity being its module export, then
  // by its serialized args. `never` args admit every definition.
  private readonly entries = new Map<
    QueryDefinition<never, unknown>,
    Map<string, CacheEntry<unknown>>
  >();
  /** Tag to the entries that carry it, filled as entries are created, for invalidation to resolve. */
  private readonly tagIndex = new Map<Tag, Set<CacheEntry<unknown>>>();

  /** The entry for `def` and `args`, created on first use. Args equal in value share one entry. */
  entryFor<TArgs, TData>(def: QueryDefinition<TArgs, TData>, args: TArgs): CacheEntry<TData> {
    const byArgs = this.entries.get(def) ?? new Map<string, CacheEntry<unknown>>();
    this.entries.set(def, byArgs);
    const key = argsKey(args);
    // Safe: every entry under `def` was created below from `def`, so it holds `def`'s data type.
    const existing = byArgs.get(key) as CacheEntry<TData> | undefined;
    if (existing) return existing;

    const entry = new CacheEntry((ctx) => def.handler(args, ctx), def.tags(args));
    byArgs.set(key, entry);
    for (const tag of entry.tags) {
      const tagged = this.tagIndex.get(tag) ?? new Set();
      this.tagIndex.set(tag, tagged.add(entry));
    }
    return entry;
  }

  /**
   * Subscribes to the entry. Fetches unless it already holds data or a fetch is running, so
   * concurrent subscribers share one request.
   */
  subscribe(entry: CacheEntry<unknown>): void {
    // Untracked: subscribing reads and writes entry signals, and must not leak into a caller's reactive context.
    untracked(() => {
      entry.subscribers++;
      if (entry.status() !== 'success' && !entry.isFetching()) void this.fetch(entry);
    });
  }

  /** Releases one subscription taken by `subscribe`. */
  unsubscribe(entry: CacheEntry<unknown>): void {
    entry.subscribers--;
  }

  /**
   * Runs the entry's handler once; its result or its failure lands in that entry, whatever the
   * subscribers moved on to meanwhile. Never rejects.
   */
  private async fetch<TData>(entry: CacheEntry<TData>) {
    entry.isFetching.set(true);
    try {
      const data = await entry.run({ signal: new AbortController().signal });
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

/**
 * Serializes JSON-like args to a stable key: object keys sorted, `undefined` fields dropped.
 * A zero-arg query's `undefined` args give the empty key.
 */
function argsKey(args: unknown): string {
  return (
    JSON.stringify(args, (_key, value: unknown) =>
      typeof value === 'object' && value !== null && !Array.isArray(value)
        ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)))
        : value,
    ) ?? ''
  );
}
