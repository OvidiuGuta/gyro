import type { PaginatedQueryDefinition } from './paginated-query';
import type { QueryDefinition } from './query';
import type { TypedTag } from './tag';

/**
 * Reads and changes cached data directly, the same way from `injectGyro()` and a channel's
 * `onEvent`. A mutation's `optimistic` hook gets `update` and `getQueryData`, working on data the
 * server has not confirmed, as `OptimisticContext` describes.
 */
export interface GyroCache {
  /**
   * Runs `fn` with the data and args of every cached entry of `def`, and shows each result at once
   * with no request. An entry without data yet gets the update when its running first load lands,
   * and none is created. Data is all that changes: status, error, staleness and polling stay.
   * `fn` runs again on the result of a fetch it overlapped, so it must be pure. It returns new
   * data, or the same reference (or an array of the same items) to leave the entry as it was.
   * If `fn` throws, no entry changes and the caller gets the error. If it throws only on a landing
   * fetch, that fetch's data shows without it and Angular's `ErrorHandler` gets the error.
   */
  update<TArgs, TData>(
    def: QueryDefinition<TArgs, TData>,
    // Around the whole function: this resolves `TData` before `fn`'s body is checked. With `NoInfer`
    // on its parts, `{ ...task, status: 'done' }` would widen to `string` and be rejected.
    fn: NoInfer<(data: TData, args: TArgs) => TData>,
  ): void;
  /**
   * Runs `fn` with the items and args of every cached list of a paginated query, on the same terms.
   * The items are all pages loaded so far as one list. Where the list goes on stays as the server
   * sent it, `hasMore`, `lastResult` and the next Page included.
   */
  update<TArgs, TItem, TPage, TResult>(
    def: PaginatedQueryDefinition<TArgs, TItem, TPage, TResult>,
    fn: NoInfer<(items: TItem[], args: TArgs) => TItem[]>,
  ): void;
  /**
   * Runs `fn` with the data of every cached entry carrying the Typed Tag `tag`, whatever its query,
   * on the same terms as for a query definition, so a `Task[]` tag reaches plain and paginated lists
   * alike. Skips an entry whose query carries it as `invalidationOnly`.
   */
  update<TData>(tag: TypedTag<TData>, fn: NoInfer<(data: TData) => TData>): void;
  /**
   * The server data of a zero-arg query, or `undefined` when it is not cached. Never fetches or
   * creates an entry, and is not reactive: use `injectQuery` to follow a query.
   */
  getQueryData<TData>(def: QueryDefinition<void, TData>): TData | undefined;
  /** The server data of the exact entry for `args`, on the same terms as for a zero-arg query. */
  getQueryData<TArgs, TData>(
    def: QueryDefinition<TArgs, TData>,
    args: NoInfer<TArgs>,
  ): TData | undefined;
  /** The items of a zero-arg paginated query, all loaded pages as one list, on the same terms. */
  getQueryData<TItem, TPage, TResult>(
    def: PaginatedQueryDefinition<void, TItem, TPage, TResult>,
  ): TItem[] | undefined;
  /** The items of a paginated query's exact entry for `args`, on the same terms. */
  getQueryData<TArgs, TItem, TPage, TResult>(
    def: PaginatedQueryDefinition<TArgs, TItem, TPage, TResult>,
    args: NoInfer<TArgs>,
  ): TItem[] | undefined;
  /**
   * Provides the full value of a zero-arg query as fresh, successful data, creating its entry if
   * it is not cached. Sends no request and skips the query's schema. Takes no paginated query, as
   * Gyro would not know which Page comes after a list written by hand.
   */
  setQueryData<TData>(def: QueryDefinition<void, TData>, value: NoInfer<TData>): void;
  /** Provides the full value of the exact entry for `args`, on the same terms as for a zero-arg query. */
  setQueryData<TArgs, TData>(
    def: QueryDefinition<TArgs, TData>,
    args: NoInfer<TArgs>,
    value: NoInfer<TData>,
  ): void;
}
