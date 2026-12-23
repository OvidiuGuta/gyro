import { InjectionToken } from '@angular/core';
import type { ChannelControls, ChannelDefinition } from './channel';

/**
 * Internal handler interception seam used by `ng-gyro/testing`.
 * Replaces resolved handler execution while preserving `QueryEngine` Setup Factory execution,
 * caching, deduplication, tag invalidation, and `reset()`.
 */
export interface ɵGyroHandlerInterceptor {
  /** `ctx` holds the Page to load only when `def` is a paginated query. */
  execute(
    def: object,
    args: unknown,
    ctx: { readonly signal: AbortSignal; readonly page?: unknown },
  ): Promise<unknown>;
}

/** Internal injection token binding a handler interceptor for `QueryEngine`. */
export const ɵGYRO_HANDLER_INTERCEPTOR = new InjectionToken<ɵGyroHandlerInterceptor>(
  'GYRO_HANDLER_INTERCEPTOR',
);

/**
 * Internal Change Channel interception seam used by `ng-gyro/testing`.
 * Replaces channel `connect` execution while preserving Setup Factory execution, `onEvent`
 * handling, coalescing, subscriber-gated lifecycle, `reset()`, and root destroy teardown.
 */
export interface ɵGyroChannelInterceptor {
  register(channels: readonly ChannelDefinition<never>[]): void;
  connect(def: ChannelDefinition<never>, controls: ChannelControls<unknown>): () => void;
}

/** Internal injection token binding a channel interceptor for `QueryEngine`. */
export const ɵGYRO_CHANNEL_INTERCEPTOR = new InjectionToken<ɵGyroChannelInterceptor>(
  'GYRO_CHANNEL_INTERCEPTOR',
);
