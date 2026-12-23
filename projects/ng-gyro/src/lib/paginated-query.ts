import type { Signal } from '@angular/core';
import {
  type InferredArgs,
  type QueryConfig,
  type QueryContext,
  type QueryData,
  type QueryRef,
  resolveConfig,
  type ResolvedQuery,
} from './query';
import type { StandardSchemaV1 } from './standard-schema';
import type { HandlerResult } from './subscribable';
import type { QueryTag, Tag } from './tag';

/** What the engine hands a paginated query's handler beside its args. */
export interface PageContext<TPage> extends QueryContext {
  /** The Page to load. */
  readonly page: TPage;
}

/** How a paginated query's Page Results make one list. */
export interface PageRules<TItem, TPage, TResult> {
  /** The Page every list starts from. The type of all its Pages is inferred from it. */
  readonly firstPage: TPage;
  /** Where the items sit in a Page Result. */
  readonly items: (result: TResult) => readonly TItem[];
  /** The Page after `page`, worked out from its result, or `undefined` or `null` to end the list. */
  readonly nextPage: (result: TResult, page: TPage) => NoInfer<TPage> | null | undefined;
  /** What identifies an item, so one that is already in the list is not added again. */
  readonly itemId?: (item: TItem) => unknown;
}

/**
 * A tag a paginated query of `TItem` can carry: any that declares no data, or a `TypedTag<TItem[]>`.
 * Any tag at all while `TItem` is unknown, as TypeScript checks `tags` once before it has inferred
 * the items, and again after.
 */
type ListTag<TItem> = unknown extends TItem ? Tag : QueryTag<TItem[]>;

/** What `definePaginatedQuery` takes: a query's config, with each request loading one Page. */
type PaginatedQueryConfig<
  TArgs,
  TReturn extends HandlerResult<unknown>,
  TItem,
  TPage,
  TSchema extends StandardSchemaV1 | undefined,
> = QueryConfig<TArgs, TReturn, TSchema, ListTag<NoInfer<TItem>>, PageContext<NoInfer<TPage>>> &
  PageRules<TItem, TPage, QueryData<TReturn, TSchema>>;

/** A definition's config with its tags resolved to a function of the args. */
export type ResolvedPaginatedQuery<TArgs, TItem, TPage, TResult> = ResolvedQuery<
  TArgs,
  TResult,
  PageContext<TPage>
> &
  PageRules<TItem, TPage, TResult>;

/**
 * A read operation that loads one growing list a page at a time, identified by the object
 * `definePaginatedQuery` returns. It holds no state.
 */
export interface PaginatedQueryDefinition<TArgs, TItem, TPage, TResult> {
  /** The Setup Factory, run as `QueryDefinition`'s is. */
  readonly setup: () => ResolvedPaginatedQuery<TArgs, TItem, TPage, TResult>;
}

/**
 * Any paginated query's `PageRules`, for the cache, which only hands them the results and Pages of
 * their own query. Methods, as TypeScript lets those stand for ones with narrower parameters.
 */
export interface AnyPageRules {
  readonly firstPage: unknown;
  items(result: unknown): readonly unknown[];
  nextPage(result: unknown, page: unknown): unknown;
  itemId?(item: unknown): unknown;
}

/**
 * Either kind of query definition, as the cache sees it: its args and the data its entries hold,
 * which for a paginated one is the list of its items.
 */
export interface CacheableDefinition<TArgs, TData> {
  readonly setup: () =>
    ResolvedQuery<TArgs, TData> | (ResolvedQuery<TArgs, unknown, never> & AnyPageRules);
}

/** The signals and triggers `injectPaginatedQuery` returns: a query's, on one flat list, and these. */
export interface PaginatedQueryRef<TItem, TResult> extends QueryRef<TItem[]> {
  /** Whether there is a next page to load. False until the first page has loaded. */
  readonly hasMore: Signal<boolean>;
  /** True from a `loadMore()` call until that page settles, while it waits for a refresh too. */
  readonly isLoadingMore: Signal<boolean>;
  /**
   * Why the next page failed to load, until the next `loadMore()` or a successful refresh clears it.
   * The list, `status` and `error` stay as they were: those two tell of the first load and refreshes.
   */
  readonly loadMoreError: Signal<unknown>;
  /** The last Page Result as the server sent it, for what it holds beside the items, such as a total. */
  readonly lastResult: Signal<TResult | undefined>;
  /**
   * Loads the next page onto the end of the list, once the running refresh ends if there is one.
   * Does nothing when there is none or while one is already loading or waiting, so a scroll trigger
   * can call it freely. After a failure it asks for the same page again, so a trigger should wait
   * while `loadMoreError` is set.
   */
  loadMore(): void;
}

/**
 * Declares a query that loads one growing list a page at a time. It takes what `defineQuery` does,
 * and `firstPage`, `items` and `nextPage`; the handler gets the Page to load as `ctx.page`. A Page
 * is any value the API needs, such as `{ skip, take }`, a page number or a cursor. `nextPage` works
 * the next one out from the last result, and ends the list by returning `undefined` or `null`:
 * `nextPage: ({ items }, { skip, take }) => items.length < take ? undefined : { skip: skip + take, take }`.
 * An API with no first cursor writes `firstPage: undefined as string | undefined`.
 * An optional `itemId` drops an item that is already in the list, such as one that a newer item
 * pushed down into the next page.
 * All types are inferred; write `handler` before `items`, and `items` before `nextPage`, as
 * TypeScript infers left to right. A `schema` validates each Page Result, and a Typed Tag must
 * declare the list of items.
 * Export it from a module and pass it to `injectPaginatedQuery`.
 */
export function definePaginatedQuery<
  TArgs,
  TReturn extends HandlerResult<unknown>,
  TItem,
  TPage,
  TSchema extends StandardSchemaV1 | undefined = undefined,
>(
  config:
    | PaginatedQueryConfig<TArgs, TReturn, TItem, TPage, TSchema>
    | (() => PaginatedQueryConfig<TArgs, TReturn, TItem, TPage, TSchema>),
): PaginatedQueryDefinition<InferredArgs<TArgs>, TItem, TPage, QueryData<TReturn, TSchema>> {
  return {
    // Safe: `resolveConfig` passes the `PageRules` through, and the rest for the reasons
    // `defineQuery` gives.
    setup: () =>
      resolveConfig(config) as ResolvedPaginatedQuery<
        InferredArgs<TArgs>,
        TItem,
        TPage,
        QueryData<TReturn, TSchema>
      >,
  };
}
