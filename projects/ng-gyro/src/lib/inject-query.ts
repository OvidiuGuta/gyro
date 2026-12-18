import { DestroyRef, inject } from '@angular/core';
import type { QueryDefinition, QueryRef } from './query';
import { QueryEngine } from './query-engine';

/**
 * Reads a zero-arg query as signals: `readonly tasks = injectQuery(tasks.list)`.
 * Must run in an injection context; the subscription is released when that context is destroyed.
 * Needs no provider: the cache lives in the root injector.
 */
export function injectQuery<TData>(def: QueryDefinition<void, TData>): QueryRef<TData> {
  const engine = inject(QueryEngine);
  const entry = engine.subscribe(def);
  inject(DestroyRef).onDestroy(() => engine.unsubscribe(entry));
  return entry.ref;
}
