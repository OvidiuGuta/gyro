import { inject } from '@angular/core';
import { createCallRef } from './call-ref';
import type { MutationDefinition, MutationRef } from './mutation';
import { QueryEngine } from './query-engine';

/**
 * Binds a mutation definition to reactive signals and trigger methods.
 * Overlapping calls run concurrently: `lastResult`, `error` and `status` reflect only the
 * latest-started call, while `isPending` stays `true` until every in-flight call settles.
 * Destroying the host component does not abort in-flight calls; they still complete, confirm or
 * undo their optimistic changes, and invalidate tags on success.
 * Must run in an injection context. Needs no provider: the engine lives in the root injector.
 */
export function injectMutation<TArgs, TData>(
  def: MutationDefinition<TArgs, TData>,
): MutationRef<TArgs, TData> {
  const { fire, fireAsync, ...state } = createCallRef(inject(QueryEngine), def);
  return { ...state, mutate: fire, mutateAsync: fireAsync };
}
