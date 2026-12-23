import { computed } from '@angular/core';
import { injectEntry, type SKIP } from './inject-entry';
import type { PaginatedQueryDefinition, PaginatedQueryRef } from './paginated-query';
import type { QueryOptions } from './query';

/**
 * Reads a paginated query as signals: `data` is one flat list of the items loaded so far, and
 * `loadMore()` adds the next page. Takes args, `SKIP` and options as `injectQuery` does, and must
 * run in an injection context too. Every component reading the same query and args shares one list,
 * and coming back to it shows every page loaded before.
 */
export function injectPaginatedQuery<TItem, TPage, TResult>(
  def: PaginatedQueryDefinition<void, TItem, TPage, TResult>,
  options?: QueryOptions,
): PaginatedQueryRef<TItem, TResult>;
export function injectPaginatedQuery<TArgs, TItem, TPage, TResult>(
  def: PaginatedQueryDefinition<TArgs, TItem, TPage, TResult>,
  args: () => NoInfer<TArgs> | typeof SKIP,
  options?: QueryOptions,
): PaginatedQueryRef<TItem, TResult>;
export function injectPaginatedQuery<TArgs, TItem, TPage, TResult>(
  def: PaginatedQueryDefinition<TArgs, TItem, TPage, TResult>,
  argsOrOptions?: (() => TArgs | typeof SKIP) | QueryOptions,
  maybeOptions?: QueryOptions,
): PaginatedQueryRef<TItem, TResult> {
  const { engine, ref, entry, shown, liveEntry } = injectEntry<TArgs, TItem[]>(
    def,
    argsOrOptions,
    maybeOptions,
  );
  return {
    ...ref,
    hasMore: computed(() => entry()?.hasMore() ?? false),
    isLoadingMore: computed(() => entry()?.isLoadingMore() ?? false),
    loadMoreError: computed(() => entry()?.loadMoreError()),
    // Safe: `def`'s entries only hold the results of its own handler.
    lastResult: computed(() => shown()?.paging()?.lastResult as TResult | undefined),
    loadMore: () => {
      const current = liveEntry();
      if (current) engine.loadMore(current);
    },
  };
}
