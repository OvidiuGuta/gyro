import type { Signal } from '@angular/core';
import { validate } from './schema-validation';
import type { StandardSchemaV1 } from './standard-schema';
import type { Tag } from './tag';

/** What the engine hands a mutation handler beside its args. */
export interface MutationContext {
  /** Aborted only when `injectGyro().reset()` runs, never on component destruction. */
  readonly signal: AbortSignal;
}

/** A handler's first parameter left untyped infers `unknown`, which means the mutation takes no args. */
type InferredArgs<TArgs> = unknown extends TArgs ? void : TArgs;

/** A mutation's result: the schema's output when it has one, otherwise what the handler resolves to. */
type MutationData<TResult, TSchema> = TSchema extends StandardSchemaV1
  ? StandardSchemaV1.InferOutput<TSchema>
  : TResult;

/** Tuple of arguments accepted by `mutate` / `mutateAsync`: empty for zero-arg mutations, `[args]` otherwise. */
export type MutationCallArgs<TArgs> = [TArgs] extends [void] ? [] : [args: TArgs];

/** What a Setup Factory returns, and what `defineMutation` takes directly when nothing needs injecting. */
interface MutationConfig<TArgs, TResult, TSchema extends StandardSchemaV1 | undefined> {
  readonly handler: (args: TArgs, ctx: MutationContext) => Promise<TResult>;
  readonly invalidates?:
    | readonly Tag[]
    | ((
        args: NoInfer<InferredArgs<TArgs>>,
        result: NoInfer<MutationData<TResult, TSchema>>,
      ) => readonly Tag[]);
  /** Validates the handler's result before invalidation and before it resolves; its output becomes `lastResult`. */
  readonly schema?: TSchema;
}

/** A definition's config with its `invalidates` resolved to a function of `(args, result)`. */
export interface ResolvedMutation<TArgs, TData> {
  readonly handler: (args: TArgs, ctx: MutationContext) => Promise<TData>;
  /** The tags to invalidate once the handler and optional schema succeed. */
  readonly invalidates: (args: TArgs, result: TData) => readonly Tag[];
}

/** A write operation, identified by the object `defineMutation` returns. It holds no state. */
export interface MutationDefinition<TArgs, TData> {
  /**
   * The Setup Factory. The engine runs it in its root injection context, once per root injector
   * on first use, and keeps the result beside that injector's cache.
   */
  readonly setup: () => ResolvedMutation<TArgs, TData>;
}

/** `idle` initially and after `reset()`; otherwise reflects the latest-started call. */
export type MutationStatus = 'idle' | 'pending' | 'success' | 'error';

/** The read-only signals and triggers `injectMutation` returns for one component-scoped handle. */
export interface MutationRef<TArgs, TData> {
  /** True while at least one call started on this ref is still in flight. */
  readonly isPending: Signal<boolean>;
  readonly lastResult: Signal<TData | undefined>;
  readonly error: Signal<unknown>;
  readonly status: Signal<MutationStatus>;
  /** Fire-and-forget trigger: captures any error on the ref with no unhandled promise rejection. */
  mutate(...args: MutationCallArgs<TArgs>): void;
  /** Async trigger: resolves with the validated result or rejects on error while updating ref signals. */
  mutateAsync(...args: MutationCallArgs<TArgs>): Promise<TData>;
  /** Clears ref state back to `idle` and ignores settlements of earlier in-flight calls. */
  reset(): void;
}

/**
 * Declares a mutation around any async `handler(args, ctx)`, with the tags it invalidates on
 * success: a static list, or a resolver `(args, result) => Tag[]`.
 * Takes the config, or a Setup Factory returning it, `defineMutation(() => { const api =
 * inject(Api); return { handler: ... } })`, which may `inject()` services. The factory runs
 * lazily, once per root injector, the first time a mutation is invoked.
 * Args and result are inferred from the handler; an untyped first parameter means a zero-arg
 * mutation. An optional Standard Schema validates the result, sync or async, failing with
 * `SchemaValidationError` (and skipping invalidation) when invalid, and driving the inferred
 * result type. Write `handler` before an `invalidates` resolver so TypeScript infers `args` and
 * `result` left to right.
 * Export it from a module and pass it to `injectMutation`.
 */
export function defineMutation<
  TArgs,
  TResult,
  TSchema extends StandardSchemaV1 | undefined = undefined,
>(
  config: MutationConfig<TArgs, TResult, TSchema> | (() => MutationConfig<TArgs, TResult, TSchema>),
): MutationDefinition<InferredArgs<TArgs>, MutationData<TResult, TSchema>> {
  return {
    setup: () => {
      const {
        handler,
        invalidates = [],
        schema,
      } = typeof config === 'function' ? config() : config;
      // Safe: functions typed for `unknown` args accept the `undefined` a zero-arg mutation passes,
      // and the handler resolves `MutationData`: the schema's output when there is a schema, the
      // handler's own result otherwise.
      return {
        handler: schema
          ? async (args: TArgs, ctx: MutationContext) => validate(schema, await handler(args, ctx))
          : handler,
        invalidates: typeof invalidates === 'function' ? invalidates : () => invalidates,
      } as ResolvedMutation<InferredArgs<TArgs>, MutationData<TResult, TSchema>>;
    },
  };
}
