import { computed, inject, signal } from '@angular/core';
import type {
  MutationCallArgs,
  MutationDefinition,
  MutationRef,
  MutationStatus,
} from './mutation';
import { QueryEngine } from './query-engine';

/**
 * Binds a mutation definition to reactive signals and trigger methods.
 * Overlapping calls run concurrently: `lastResult`, `error` and `status` reflect only the
 * latest-started call, while `isPending` stays `true` until every in-flight call settles.
 * Destroying the host component does not abort in-flight calls; they still complete and
 * invalidate tags on success.
 * Must run in an injection context. Needs no provider: the engine lives in the root injector.
 */
export function injectMutation<TArgs, TData>(
  def: MutationDefinition<TArgs, TData>,
): MutationRef<TArgs, TData> {
  const engine = inject(QueryEngine);
  const status = signal<MutationStatus>('idle');
  const lastResult = signal<TData | undefined>(undefined);
  const error = signal<unknown>(undefined);
  const activeCount = signal(0);
  const isPending = computed(() => activeCount() > 0);
  let latestCallId = 0;

  const execute = async (args: TArgs): Promise<TData> => {
    const callId = ++latestCallId;
    activeCount.update((n) => n + 1);
    status.set('pending');
    error.set(undefined);
    try {
      const result = await engine.runMutation(def, args);
      if (callId === latestCallId) {
        lastResult.set(result);
        error.set(undefined);
        status.set('success');
      }
      return result;
    } catch (err) {
      if (callId === latestCallId) {
        error.set(err);
        status.set('error');
      }
      throw err;
    } finally {
      activeCount.update((n) => n - 1);
    }
  };

  return {
    isPending,
    lastResult: lastResult.asReadonly(),
    error: error.asReadonly(),
    status: status.asReadonly(),
    mutate: (...[args]: MutationCallArgs<TArgs>): void => {
      if (engine.isServer) return;
      // Safe: zero-arg mutations pass `undefined` as `void`, which matches `TArgs`.
      void execute(args as TArgs).catch(() => {
        // Error is already captured on `error` and `status` by `execute`.
      });
    },
    mutateAsync: (...[args]: MutationCallArgs<TArgs>): Promise<TData> => {
      if (engine.isServer) return new Promise<TData>(() => undefined);
      // Safe: zero-arg mutations pass `undefined` as `void`, which matches `TArgs`.
      return execute(args as TArgs);
    },
    reset: (): void => {
      latestCallId++;
      status.set('idle');
      lastResult.set(undefined);
      error.set(undefined);
    },
  };
}
