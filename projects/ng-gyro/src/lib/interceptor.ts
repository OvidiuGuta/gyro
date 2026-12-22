import { InjectionToken } from '@angular/core';

/**
 * Internal handler interception seam used by `ng-gyro/testing`.
 * Replaces resolved handler execution while preserving `QueryEngine` Setup Factory execution,
 * caching, deduplication, tag invalidation, and `reset()`.
 */
export interface ɵGyroHandlerInterceptor {
  execute(def: object, args: unknown, ctx: { readonly signal: AbortSignal }): Promise<unknown>;
}

/** Internal injection token binding a handler interceptor for `QueryEngine`. */
export const ɵGYRO_HANDLER_INTERCEPTOR = new InjectionToken<ɵGyroHandlerInterceptor>(
  'GYRO_HANDLER_INTERCEPTOR',
);
