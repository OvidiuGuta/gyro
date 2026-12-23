import { injectEntry, type SKIP } from './inject-entry';
import type { QueryDefinition, QueryOptions, QueryRef } from './query';

export { SKIP } from './inject-entry';

/**
 * Reads a query as signals. A zero-arg query takes no args, `injectQuery(tasks.list, options?)`;
 * any other (or a zero-arg query using `SKIP`) takes a function or signal of its args,
 * `injectQuery(tasks.byId, this.id, options?)`, or `SKIP`.
 * Optional `options` configure per-subscriber behavior such as static or reactive `pollIntervalMs`
 * (`false` disables polling, `undefined` inherits the definition default).
 * When the args change in value the ref moves to their entry: empty and loading, or at once
 * if already cached. With `keepPreviousData` it shows the last data until the new args load.
 * Must run in an injection context; the subscription is released when that context is destroyed.
 * Needs no provider: the cache lives in the root injector.
 */
export function injectQuery<TData>(
  def: QueryDefinition<void, TData>,
  options?: QueryOptions,
): QueryRef<TData>;
export function injectQuery<TArgs, TData>(
  def: QueryDefinition<TArgs, TData>,
  args: () => NoInfer<TArgs> | typeof SKIP,
  options?: QueryOptions,
): QueryRef<TData>;
export function injectQuery<TArgs, TData>(
  def: QueryDefinition<TArgs, TData>,
  argsOrOptions?: (() => TArgs | typeof SKIP) | QueryOptions,
  maybeOptions?: QueryOptions,
): QueryRef<TData> {
  return injectEntry(def, argsOrOptions, maybeOptions).ref;
}
