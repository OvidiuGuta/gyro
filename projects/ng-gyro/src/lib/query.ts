import type { Signal } from '@angular/core';
import type { Tag } from './tag';

/** What the engine hands a handler beside its args. */
export interface QueryContext {
  readonly signal: AbortSignal;
}

/** A read operation, identified by the object `defineQuery` returns. It holds no state. */
export interface QueryDefinition<TArgs, TData> {
  readonly handler: (args: TArgs, ctx: QueryContext) => Promise<TData>;
  readonly tags: readonly Tag[];
}

/** `pending` until the first fetch settles; `idle` is reserved for skipped args. */
export type QueryStatus = 'idle' | 'pending' | 'success' | 'error';

/** The read-only signals `injectQuery` returns for one Cache Entry. */
export interface QueryRef<TData> {
  readonly data: Signal<TData | undefined>;
  readonly error: Signal<unknown>;
  readonly status: Signal<QueryStatus>;
  /** True only while a fetch runs and there is no data yet. */
  readonly isLoading: Signal<boolean>;
  /** True during any fetch. */
  readonly isFetching: Signal<boolean>;
}

/** A handler's first parameter left untyped infers `unknown`, which means the query takes no args. */
type InferredArgs<TArgs> = unknown extends TArgs ? void : TArgs;

/**
 * Declares a query around any async `handler(args, ctx)`, with the tags it belongs to.
 * Args and data are inferred from the handler; an untyped first parameter means a zero-arg query.
 * Export it from a module and pass it to `injectQuery`.
 */
export function defineQuery<TArgs, TData>(config: {
  readonly handler: (args: TArgs, ctx: QueryContext) => Promise<TData>;
  readonly tags?: readonly Tag[];
}): QueryDefinition<InferredArgs<TArgs>, TData> {
  return {
    // Safe: a handler typed for `unknown` args accepts the `undefined` a zero-arg query passes.
    handler: config.handler as QueryDefinition<InferredArgs<TArgs>, TData>['handler'],
    tags: config.tags ?? [],
  };
}
