import { InjectionToken } from '@angular/core';
import type { ChannelDefinition } from './channel';

/** Gyro's tunables, each optional, overriding its default. */
export interface GyroConfig {
  /** How many unsubscribed entries stay cached; the least recently used goes first. Default 100. */
  readonly maxIdleEntries?: number;
  /** Root-level Change Channels registered for this app. Default empty. */
  readonly channels?: readonly ChannelDefinition<never>[];
}

export const GYRO_CONFIG_DEFAULTS: Required<GyroConfig> = {
  maxIdleEntries: 100,
  channels: [],
};

/** The config in effect: the defaults, overridden by whatever `provideGyro` was given. */
export const GYRO_CONFIG = new InjectionToken<Required<GyroConfig>>('GYRO_CONFIG', {
  providedIn: 'root',
  factory: () => GYRO_CONFIG_DEFAULTS,
});
