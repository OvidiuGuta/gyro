import { inject } from '@angular/core';
import type { QueryDataUpdater, QueryDefinition } from './query';
import { QueryEngine } from './query-engine';
import type { Tag } from './tag';

/** Imperative controls for the root injector's Gyro cache, returned by `injectGyro`. */
export interface GyroHandle {
  /** Refreshes subscribed entries carrying any of `tags` and marks unsubscribed ones stale. */
  invalidate(...tags: readonly Tag[]): void;
  /** Drops all cached entries, aborts in-flight fetches and writes, and resets mounted refs to `idle`. */
  reset(): void;
  /** Synchronously writes or updates cached data for a zero-arg query without fetching or re-running its schema. */
  setQueryData<TData>(
    def: QueryDefinition<void, TData>,
    updater: QueryDataUpdater<NoInfer<TData>>,
  ): void;
  /** Synchronously writes or updates cached data for a parameterized query without fetching or re-running its schema. */
  setQueryData<TArgs, TData>(
    def: QueryDefinition<TArgs, TData>,
    args: NoInfer<TArgs>,
    updater: QueryDataUpdater<NoInfer<TData>>,
  ): void;
}

/**
 * Returns imperative controls for this root injector's Gyro cache.
 * Must run in an injection context.
 */
export function injectGyro(): GyroHandle {
  const engine = inject(QueryEngine);
  function setQueryData<TData>(
    def: QueryDefinition<void, TData>,
    updater: QueryDataUpdater<NoInfer<TData>>,
  ): void;
  function setQueryData<TArgs, TData>(
    def: QueryDefinition<TArgs, TData>,
    args: NoInfer<TArgs>,
    updater: QueryDataUpdater<NoInfer<TData>>,
  ): void;
  function setQueryData<TArgs, TData>(
    def: QueryDefinition<TArgs, TData>,
    ...rest: [QueryDataUpdater<TData>] | [TArgs, QueryDataUpdater<TData>]
  ): void {
    if (rest.length === 1) {
      // Safe: the 2-arg overload is for zero-arg queries (`TArgs = void`), so `rest[0]` is the updater.
      engine.setQueryData(def, undefined as TArgs, rest[0]);
    } else {
      engine.setQueryData(def, rest[0], rest[1]);
    }
  }
  return {
    invalidate: (...tags) => engine.invalidateTags(tags),
    reset: () => engine.reset(),
    setQueryData,
  };
}
