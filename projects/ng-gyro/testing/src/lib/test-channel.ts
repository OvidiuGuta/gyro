import { Injectable } from '@angular/core';
import type { ChannelControls, ChannelDefinition, ɵGyroChannelInterceptor } from 'ng-gyro';

/** Handle returned by `GyroTestingController.channel(def)` for controlling an intercepted Change Channel. */
export interface TestChannel<TEvent> {
  /** Dispatches a typed fake event through the channel's real `onEvent` handler. Throws if disconnected. */
  emit(event: NoInfer<TEvent>): void;
  /** Triggers a fake transport reconnect through the channel's real reconnect catch-up path. Throws if disconnected. */
  reconnect(): void;
  /** Whether the channel is currently connected (subscriber-gated; flips `false` on `reset()` or root destroy). */
  readonly connected: boolean;
}

interface ChannelRecord {
  controls: ChannelControls<unknown> | undefined;
}

function requireControls(
  record: ChannelRecord,
  action: 'emit' | 'reconnect',
): ChannelControls<unknown> {
  if (!record.controls) {
    throw new Error(
      `Cannot ${action} on a disconnected channel. Mount a query subscriber first and ensure injectGyro().reset() has not disconnected it.`,
    );
  }
  return record.controls;
}

/** Internal `ɵGyroChannelInterceptor` capturing registered Change Channels and exposing strict test controls. */
@Injectable()
export class TestingChannelInterceptor implements ɵGyroChannelInterceptor {
  private readonly channels = new Map<ChannelDefinition<never>, ChannelRecord>();

  register(channels: readonly ChannelDefinition<never>[]): void {
    for (const def of channels) {
      if (!this.channels.has(def)) {
        this.channels.set(def, { controls: undefined });
      }
    }
  }

  connect(def: ChannelDefinition<never>, controls: ChannelControls<unknown>): () => void {
    const record = this.channels.get(def) ?? { controls: undefined };
    this.channels.set(def, record);
    record.controls = controls;
    return () => {
      if (record.controls === controls) {
        record.controls = undefined;
      }
    };
  }

  channel<TEvent>(def: ChannelDefinition<TEvent>): TestChannel<TEvent> {
    const record = this.channels.get(def);
    if (!record) {
      throw new Error(
        'Channel is not registered. Register it via provideGyro({ channels: [...] }) before calling controller.channel(def).',
      );
    }
    return {
      get connected(): boolean {
        return record.controls !== undefined;
      },
      emit(event: NoInfer<TEvent>): void {
        requireControls(record, 'emit').emit(event);
      },
      reconnect(): void {
        requireControls(record, 'reconnect').reconnect();
      },
    };
  }
}
