import type { Signal } from '@angular/core';
import type { StandardSchemaV1 } from './standard-schema';
import { type HandlerResult, type InferHandlerResult, wrapHandler } from './subscribable';
import type { QueryTag, Tag } from './tag';

/** What the engine hands a handler beside its args. */
export interface QueryContext {
  readonly signal: AbortSignal;
}

/** What a Setup Factory returns, and what `defineQuery` takes directly when nothing needs injecting. */
interface QueryConfig<
  TArgs,
  TReturn extends HandlerResult<unknown>,
  TSchema extends StandardSchemaV1 | undefined,
> {
  readonly handler: (args: TArgs, ctx: QueryContext) => TReturn;
  readonly tags?:
    | readonly QueryTag<NoInfer<QueryData<TReturn, TSchema>>>[]
    | ((args: NoInfer<TArgs>) => readonly QueryTag<NoInfer<QueryData<TReturn, TSchema>>>[]);
  /** Validates the handler's result before it reaches the cache; its output becomes `data`. */
  readonly schema?: TSchema;
  /** Default fixed-delay polling interval in milliseconds; non-positive or non-finite values disable polling. */
  readonly pollIntervalMs?: number;
}

/** A query's data: the schema's output when it has one, otherwise what the handler resolves to. */
type QueryData<TReturn, TSchema> = TSchema extends StandardSchemaV1
  ? StandardSchemaV1.InferOutput<TSchema>
  : InferHandlerResult<TReturn>;

/** A definition's config with its tags resolved to a function of the args. */
export interface ResolvedQuery<TArgs, TData> {
  readonly handler: (args: TArgs, ctx: QueryContext) => Promise<TData>;
  /** The tags the entry for `args` belongs to. */
  readonly tags: (args: TArgs) => readonly Tag[];
  /** Normalized positive finite default polling interval in milliseconds, or `undefined` when disabled. */
  readonly pollIntervalMs: number | undefined;
}

/** A read operation, identified by the object `defineQuery` returns. It holds no state. */
export interface QueryDefinition<TArgs, TData> {
  /**
   * The Setup Factory. The engine runs it in its root injection context, once per root injector
   * on first use, and keeps the result beside that injector's cache.
   */
  readonly setup: () => ResolvedQuery<TArgs, TData>;
}

/** Raw per-subscriber poll interval value before normalization. */
export type PollIntervalInput = number | false | undefined;

/** Options passed to `injectQuery` to configure per-subscriber behavior. */
export interface QueryOptions {
  /**
   * Fixed-delay polling interval in milliseconds for this subscriber, or a reactive getter/signal.
   * `false` disables polling even when `defineQuery` sets a default; `undefined` inherits the
   * definition default; non-positive (`<= 0`) or non-finite values disable polling.
   */
  readonly pollIntervalMs?: PollIntervalInput | (() => PollIntervalInput);
  /**
   * When the args change, keeps the data of the last args that had some until the new ones load.
   * `status` is `pending` meanwhile and `isLoading` is false. A failed load shows no data, and
   * `SKIP` and `reset()` drop the kept data. Default: false.
   */
  readonly keepPreviousData?: boolean;
}

/** `pending` until the first fetch settles; `idle` when args are `SKIP`ped or detached by `reset()`. */
export type QueryStatus = 'idle' | 'pending' | 'success' | 'error';

/** The read-only signals `injectQuery` returns for one Cache Entry. */
export interface QueryRef<TData> {
  readonly data: Signal<TData | undefined>;
  readonly error: Signal<unknown>;
  readonly status: Signal<QueryStatus>;
  /** True only while a fetch runs and there is no data to show. */
  readonly isLoading: Signal<boolean>;
  /** True during any fetch. */
  readonly isFetching: Signal<boolean>;
  /** Refetches the active entry, queues a Trailing Refetch if fetching, re-attaches after `reset()`, or does nothing when skipped. */
  invalidate(): void;
}

/** A handler's first parameter left untyped infers `unknown`, which means the query takes no args. */
type InferredArgs<TArgs> = unknown extends TArgs ? void : TArgs;

/** Normalizes a poll interval to a positive finite number of milliseconds, or `undefined` when disabled. */
export function normalizePollInterval(interval: PollIntervalInput): number | undefined {
  return typeof interval === 'number' && Number.isFinite(interval) && interval > 0
    ? interval
    : undefined;
}

/**
 * Declares a query around any `handler(args, ctx)` returning a `Promise` or structural
 * `Subscribable` (such as an Angular `HttpClient` `Observable`), with the tags it belongs to: a
 * list, or a resolver from the args, `tags: (id) => [taskTags.byId(id)]`. A Typed Tag must declare
 * exactly the data the query caches; on any other query, wrap it in `invalidationOnly`.
 * Takes the config, or a Setup Factory returning it, `defineQuery(() => { const api = inject(Api);
 * return { handler: ... } })`, which may `inject()` services. The factory runs lazily, once per
 * root injector, the first time a component reads the query.
 * Args and data are inferred from the handler; an untyped first parameter means a zero-arg query.
 * An optional Standard Schema, `schema: TaskSchema`, validates the result, sync or async, before it
 * reaches the cache, and its output type becomes `data`'s. A result that fails it becomes the
 * query's error, a `SchemaValidationError` carrying the schema's issues.
 * An optional `pollIntervalMs` sets a default fixed-delay polling interval in milliseconds
 * (non-positive or non-finite values disable polling).
 * Args must be JSON-like: primitives, arrays and plain objects. Write `handler` before a `tags`
 * resolver: TypeScript infers left to right, so a resolver written first sees `unknown` args
 * whenever the handler leaves a parameter untyped, such as a destructured `{ signal }`.
 * Export it from a module and pass it to `injectQuery`.
 */
export function defineQuery<
  TArgs,
  TReturn extends HandlerResult<unknown>,
  TSchema extends StandardSchemaV1 | undefined = undefined,
>(
  config: QueryConfig<TArgs, TReturn, TSchema> | (() => QueryConfig<TArgs, TReturn, TSchema>),
): QueryDefinition<InferredArgs<TArgs>, QueryData<TReturn, TSchema>> {
  return {
    setup: () => {
      const {
        handler,
        tags = [],
        schema,
        pollIntervalMs,
      } = typeof config === 'function' ? config() : config;
      // Safe: functions typed for `unknown` args accept the `undefined` a zero-arg query passes,
      // and the wrapped handler resolves `QueryData`: the schema's output when there is a schema,
      // the handler's own result otherwise.
      return {
        handler: wrapHandler(handler, schema),
        tags: typeof tags === 'function' ? tags : () => tags,
        pollIntervalMs: normalizePollInterval(pollIntervalMs),
      } as ResolvedQuery<InferredArgs<TArgs>, QueryData<TReturn, TSchema>>;
    },
  };
}
