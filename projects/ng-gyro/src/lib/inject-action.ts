import { inject } from '@angular/core';
import type { ActionDefinition, ActionRef } from './action';
import { createCallRef } from './call-ref';
import { QueryEngine } from './query-engine';

/**
 * Binds an action definition to reactive signals and trigger methods without touching the cache.
 * Overlapping calls run concurrently: `lastResult`, `error` and `status` reflect only the
 * latest-started call, while `isPending` stays `true` until every in-flight call settles.
 * Destroying the host component does not abort in-flight calls; `injectGyro().reset()` does.
 * Must run in an injection context. Needs no provider: the engine lives in the root injector.
 */
export function injectAction<TArgs, TData>(
  def: ActionDefinition<TArgs, TData>,
): ActionRef<TArgs, TData> {
  const engine = inject(QueryEngine);
  const { isPending, lastResult, error, status, fire, fireAsync, reset } = createCallRef(
    engine,
    (args: TArgs) => engine.runAction(def, args),
  );
  return {
    isPending,
    lastResult,
    error,
    status,
    run: fire,
    runAsync: fireAsync,
    reset,
  };
}
