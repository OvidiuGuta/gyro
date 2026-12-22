import { TestBed } from '@angular/core/testing';
import type { ActionDefinition, MutationDefinition, QueryDefinition, Tag } from 'ng-gyro';

/** Options accepted by a direct definition test handle's `run()` method. */
export interface DefinitionRunOptions {
  readonly signal?: AbortSignal;
}

/** Argument tuple accepted by `run()`: `[options?]` for zero-arg definitions, `[args, options?]` otherwise. */
type DefinitionRunArgs<TArgs> = [TArgs] extends [void]
  ? [options?: DefinitionRunOptions]
  : [args: TArgs, options?: DefinitionRunOptions];

/** Argument tuple accepted by `tags()`: empty for zero-arg queries, `[args]` otherwise. */
type DefinitionTagsArgs<TArgs> = [TArgs] extends [void] ? [] : [args: TArgs];

/** Argument tuple accepted by `invalidates()`: `[result]` for zero-arg mutations, `[args, result]` otherwise. */
type DefinitionInvalidatesArgs<TArgs, TData> = [TArgs] extends [void]
  ? [result: TData]
  : [args: TArgs, result: TData];

/** Direct, cache-free test handle returned by `testDefinition()` for a `QueryDefinition`. */
export interface QueryTestHandle<TArgs, TData> {
  run(...args: DefinitionRunArgs<TArgs>): Promise<TData>;
  tags(...args: DefinitionTagsArgs<TArgs>): readonly Tag[];
}

/** Direct, cache-free test handle returned by `testDefinition()` for a `MutationDefinition`. */
export interface MutationTestHandle<TArgs, TData> {
  run(...args: DefinitionRunArgs<TArgs>): Promise<TData>;
  invalidates(...args: DefinitionInvalidatesArgs<TArgs, TData>): readonly Tag[];
}

/** Direct, cache-free test handle returned by `testDefinition()` for an `ActionDefinition`. */
export interface ActionTestHandle<TArgs, TData> {
  run(...args: DefinitionRunArgs<TArgs>): Promise<TData>;
}

type AnyDefinition<TArgs, TData> =
  | QueryDefinition<TArgs, TData>
  | MutationDefinition<TArgs, TData>
  | ActionDefinition<TArgs, TData>;

interface ResolvedQueryShape<TArgs, TData> {
  readonly handler: (args: TArgs, ctx: { readonly signal: AbortSignal }) => Promise<TData>;
  readonly tags: (args: TArgs) => readonly Tag[];
}

interface ResolvedMutationShape<TArgs, TData> {
  readonly handler: (args: TArgs, ctx: { readonly signal: AbortSignal }) => Promise<TData>;
  readonly invalidates: (args: TArgs, result: TData) => readonly Tag[];
}

function isResolvedQuery<TArgs, TData>(
  resolved: object,
): resolved is ResolvedQueryShape<TArgs, TData> {
  return 'tags' in resolved && typeof resolved.tags === 'function';
}

function isResolvedMutation<TArgs, TData>(
  resolved: object,
): resolved is ResolvedMutationShape<TArgs, TData> {
  return 'invalidates' in resolved && typeof resolved.invalidates === 'function';
}

/**
 * Recognizes a single `{ signal: AbortSignal }` options argument passed to a zero-arg `run(options)`.
 * `AbortSignal` is not JSON-like, so a plain object holding only an `AbortSignal` under `signal`
 * cannot collide with valid definition args.
 */
function isRunOptions(value: unknown): value is DefinitionRunOptions {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const keys = Object.keys(value);
  return (
    keys.length === 1 &&
    keys[0] === 'signal' &&
    // Safe: `keys` check above guarantees `value` is a non-null object with own property `'signal'`.
    (value as { readonly signal?: unknown }).signal instanceof AbortSignal
  );
}

/**
 * Runs `def`'s Setup Factory inside `TestBed.runInInjectionContext` and returns a cache-free test
 * handle that invokes the real handler (with `Subscribable` bridging, `AbortSignal`, and Standard
 * Schema validation) without touching `QueryEngine`.
 */
export function testDefinition<TArgs, TData>(
  def: QueryDefinition<TArgs, TData>,
): QueryTestHandle<TArgs, TData>;
export function testDefinition<TArgs, TData>(
  def: MutationDefinition<TArgs, TData>,
): MutationTestHandle<TArgs, TData>;
export function testDefinition<TArgs, TData>(
  def: ActionDefinition<TArgs, TData>,
): ActionTestHandle<TArgs, TData>;
export function testDefinition<TArgs, TData>(
  def: AnyDefinition<TArgs, TData>,
):
  | QueryTestHandle<TArgs, TData>
  | MutationTestHandle<TArgs, TData>
  | ActionTestHandle<TArgs, TData> {
  const resolved = TestBed.runInInjectionContext(() => def.setup());

  const run = (...callArgs: DefinitionRunArgs<TArgs>): Promise<TData> => {
    let args: unknown;
    let options: DefinitionRunOptions | undefined;

    if (callArgs.length >= 2) {
      args = callArgs[0];
      // Safe: two-arg invocations always pass `(args, options?)` per `DefinitionRunArgs`.
      options = callArgs[1] as DefinitionRunOptions | undefined;
    } else if (callArgs.length === 1) {
      if (isRunOptions(callArgs[0])) {
        options = callArgs[0];
      } else {
        args = callArgs[0];
      }
    }

    const signal = options?.signal ?? new AbortController().signal;
    // Safe: `args` matches `TArgs` (`undefined` for zero-arg definitions, `callArgs[0]` otherwise).
    return resolved.handler(args as TArgs, { signal });
  };

  if (isResolvedQuery<TArgs, TData>(resolved)) {
    return {
      run,
      tags: (...callArgs: DefinitionTagsArgs<TArgs>): readonly Tag[] =>
        // Safe: `callArgs[0]` is `undefined` for zero-arg queries and `TArgs` otherwise.
        resolved.tags(callArgs[0] as TArgs),
    };
  }

  if (isResolvedMutation<TArgs, TData>(resolved)) {
    return {
      run,
      invalidates: (...callArgs: DefinitionInvalidatesArgs<TArgs, TData>): readonly Tag[] => {
        if (callArgs.length >= 2) {
          // Safe: typed-arg mutations pass `(args, result)` per `DefinitionInvalidatesArgs`.
          return resolved.invalidates(callArgs[0] as TArgs, callArgs[1] as TData);
        }
        // Safe: zero-arg mutations pass `(result)` with `void` (`undefined`) args.
        return resolved.invalidates(undefined as TArgs, callArgs[0] as TData);
      },
    };
  }

  return { run };
}
