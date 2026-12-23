import { inject } from '@angular/core';
import type { GyroCache } from './gyro-cache';
import { bindCache, QueryEngine } from './query-engine';
import type { Tag } from './tag';

/** Imperative controls for the root injector's Gyro cache, returned by `injectGyro`. */
export interface GyroHandle extends GyroCache {
  /** Refreshes subscribed entries carrying any of `tags` and marks unsubscribed ones stale. */
  invalidate(...tags: readonly Tag[]): void;
  /**
   * Drops all cached entries and pending optimistic changes, aborts in-flight fetches and writes,
   * disconnects active channels, and resets mounted refs to `idle`.
   */
  reset(): void;
}

/**
 * Returns imperative controls for this root injector's Gyro cache.
 * Must run in an injection context.
 */
export function injectGyro(): GyroHandle {
  const engine = inject(QueryEngine);
  return {
    ...bindCache(engine),
    invalidate: (...tags) => engine.invalidateTags(tags),
    reset: () => engine.reset(),
  };
}
