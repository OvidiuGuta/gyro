import {
  inject,
  makeEnvironmentProviders,
  provideEnvironmentInitializer,
  type EnvironmentProviders,
} from '@angular/core';
import { GYRO_CONFIG, GYRO_CONFIG_DEFAULTS, type GyroConfig } from './config-token';
import { QueryEngine } from './query-engine';

export { GYRO_CONFIG } from './config-token';
export type { GyroConfig } from './config-token';

/**
 * Overrides Gyro's config for an app, e.g. `provideGyro({ maxIdleEntries: 50, channels: [sse] })`,
 * in its root providers. Optional: `injectQuery` works with no provider at all.
 */
export function provideGyro(config: GyroConfig = {}): EnvironmentProviders {
  // Field by field, so an option given as `undefined` keeps its default rather than erasing it.
  const resolved: Required<GyroConfig> = {
    maxIdleEntries: config.maxIdleEntries ?? GYRO_CONFIG_DEFAULTS.maxIdleEntries,
    channels: config.channels ?? GYRO_CONFIG_DEFAULTS.channels,
  };
  return makeEnvironmentProviders([
    { provide: GYRO_CONFIG, useValue: resolved },
    ...(resolved.channels.length > 0
      ? // Instantiate QueryEngine on root init so configured channels register with any
        // `ɵGYRO_CHANNEL_INTERCEPTOR` before the first query subscribes (connections stay lazy).
        [provideEnvironmentInitializer(() => void inject(QueryEngine))]
      : []),
  ]);
}
