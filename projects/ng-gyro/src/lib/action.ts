import type { Signal } from '@angular/core';
import type { CallArgs, CallStatus } from './call-ref';
import type { StandardSchemaV1 } from './standard-schema';
import { type HandlerResult, type InferHandlerResult, wrapHandler } from './subscribable';

/** What the engine hands an action handler beside its args. */
export interface ActionContext {
  /** Aborted only when `injectGyro().reset()` runs, never on component destruction. */
  readonly signal: AbortSignal;
}

/** A handler's first parameter left untyped infers `unknown`, which means the action takes no args. */
type InferredArgs<TArgs> = unknown extends TArgs ? void : TArgs;

/** An action's result: the schema's output when it has one, otherwise what the handler resolves to. */
type ActionData<TReturn, TSchema> = TSchema extends StandardSchemaV1
  ? StandardSchemaV1.InferOutput<TSchema>
  : InferHandlerResult<TReturn>;

/** What a Setup Factory returns, and what `defineAction` takes directly when nothing needs injecting. */
interface ActionConfig<
  TArgs,
  TReturn extends HandlerResult<unknown>,
  TSchema extends StandardSchemaV1 | undefined,
> {
  readonly handler: (args: TArgs, ctx: ActionContext) => TReturn;
  /** Validates the handler's result before it resolves; its output becomes `lastResult`. */
  readonly schema?: TSchema;
  /** Actions never interact with the cache; use `defineMutation` for tag invalidation. */
  readonly invalidates?: never;
  /** Actions never interact with the cache; use `defineQuery` for tagged reads. */
  readonly tags?: never;
}

/** A definition's resolved config after its Setup Factory has run. */
export interface ResolvedAction<TArgs, TData> {
  readonly handler: (args: TArgs, ctx: ActionContext) => Promise<TData>;
}

/** A cache-free one-off operation, identified by the object `defineAction` returns. It holds no state. */
export interface ActionDefinition<TArgs, TData> {
  /**
   * The Setup Factory. The engine runs it in its root injection context, once per root injector
   * on first use, and keeps the result beside that injector's cache.
   */
  readonly setup: () => ResolvedAction<TArgs, TData>;
}

/** `idle` initially and after `reset()`; otherwise reflects the latest-started call. */
export type ActionStatus = CallStatus;

/** The read-only signals and triggers `injectAction` returns for one component-scoped handle. */
export interface ActionRef<TArgs, TData> {
  /** True while at least one call started on this ref is still in flight. */
  readonly isPending: Signal<boolean>;
  readonly lastResult: Signal<TData | undefined>;
  readonly error: Signal<unknown>;
  readonly status: Signal<ActionStatus>;
  /** Fire-and-forget trigger: captures any error on the ref with no unhandled promise rejection. */
  run(...args: CallArgs<TArgs>): void;
  /** Async trigger: resolves with the validated result or rejects on error while updating ref signals. */
  runAsync(...args: CallArgs<TArgs>): Promise<TData>;
  /** Clears ref state back to `idle` and ignores settlements of earlier in-flight calls. */
  reset(): void;
}

/**
 * Declares a cache-free one-off action around any `handler(args, ctx)` returning a `Promise` or
 * structural `Subscribable` (such as an Angular `HttpClient` `Observable`).
 * Takes the config, or a Setup Factory returning it, `defineAction(() => { const api =
 * inject(Api); return { handler: ... } })`, which may `inject()` services. The factory runs
 * lazily, once per root injector, the first time an action is invoked.
 * Args and result are inferred from the handler; an untyped first parameter means a zero-arg
 * action. An optional Standard Schema validates the result, sync or async, failing with
 * `SchemaValidationError` when invalid, and driving the inferred result type.
 * Actions accept no `invalidates` or `tags` and never read, write, or invalidate any Cache Entry.
 * Export it from a module and pass it to `injectAction`.
 */
export function defineAction<
  TArgs,
  TReturn extends HandlerResult<unknown>,
  TSchema extends StandardSchemaV1 | undefined = undefined,
>(
  config: ActionConfig<TArgs, TReturn, TSchema> | (() => ActionConfig<TArgs, TReturn, TSchema>),
): ActionDefinition<InferredArgs<TArgs>, ActionData<TReturn, TSchema>> {
  return {
    setup: () => {
      const { handler, schema } = typeof config === 'function' ? config() : config;
      // Safe: functions typed for `unknown` args accept the `undefined` a zero-arg action passes,
      // and the wrapped handler resolves `ActionData`: the schema's output when there is a schema,
      // the handler's own result otherwise.
      return {
        handler: wrapHandler(handler, schema),
      } as ResolvedAction<InferredArgs<TArgs>, ActionData<TReturn, TSchema>>;
    },
  };
}
