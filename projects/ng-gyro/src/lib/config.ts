import { InjectionToken, makeEnvironmentProviders, type EnvironmentProviders } from '@angular/core';

/** Gyro's tunables, each optional, overriding its default. */
export interface GyroConfig {
  /** How many unsubscribed entries stay cached; the least recently used goes first. Default 100. */
  readonly maxIdleEntries?: number;
}

const defaults: Required<GyroConfig> = { maxIdleEntries: 100 };

/** The config in effect: the defaults, overridden by whatever `provideGyro` was given. */
export const GYRO_CONFIG = new InjectionToken<Required<GyroConfig>>('GYRO_CONFIG', {
  providedIn: 'root',
  factory: () => defaults,
});

/**
 * Overrides Gyro's config for an app, `provideGyro({ maxIdleEntries: 50 })`, in its root providers.
 * Optional: `injectQuery` works with no provider at all.
 */
export function provideGyro(config: GyroConfig = {}): EnvironmentProviders {
  // Field by field, so an option given as `undefined` keeps its default rather than erasing it.
  const resolved: Required<GyroConfig> = {
    maxIdleEntries: config.maxIdleEntries ?? defaults.maxIdleEntries,
  };
  return makeEnvironmentProviders([{ provide: GYRO_CONFIG, useValue: resolved }]);
}
