import { computed, signal, type Signal } from '@angular/core';
import type { QueryEngine, WriteDefinition } from './query-engine';

/** `idle` initially and after `reset()`; otherwise reflects the latest-started call. */
export type CallStatus = 'idle' | 'pending' | 'success' | 'error';

/** Tuple of arguments accepted by a mutation or action trigger: empty for zero-arg calls, `[args]` otherwise. */
export type CallArgs<TArgs> = [TArgs] extends [void] ? [] : [args: TArgs];

/** Shared signal state and trigger helpers behind `injectMutation` and `injectAction`. */
export interface CallRefState<TArgs, TData> {
  readonly isPending: Signal<boolean>;
  readonly lastResult: Signal<TData | undefined>;
  readonly error: Signal<unknown>;
  readonly status: Signal<CallStatus>;
  fire(...args: CallArgs<TArgs>): void;
  fireAsync(...args: CallArgs<TArgs>): Promise<TData>;
  reset(): void;
}

/**
 * Builds the reactive state machine shared by `injectMutation` and `injectAction`.
 * Tracks concurrent calls with `activeCount` (driving `isPending`) and a monotonic `latestCallId`
 * (gating `lastResult`, `error` and `status` writes so out-of-order settlements and `reset()`
 * never clobber newer state).
 */
export function createCallRef<TArgs, TData>(
  engine: QueryEngine,
  def: WriteDefinition<TArgs, TData>,
): CallRefState<TArgs, TData> {
  const status = signal<CallStatus>('idle');
  const lastResult = signal<TData | undefined>(undefined);
  const error = signal<unknown>(undefined);
  const activeCount = signal(0);
  const isPending = computed(() => activeCount() > 0);
  let latestCallId = 0;

  const execute = async (args: TArgs): Promise<TData> => {
    const callId = ++latestCallId;
    activeCount.update((n) => n + 1);
    status.set('pending');
    error.set(undefined);
    try {
      const result = await engine.runWrite(def, args);
      if (callId === latestCallId) {
        lastResult.set(result);
        error.set(undefined);
        status.set('success');
      }
      return result;
    } catch (err) {
      if (callId === latestCallId) {
        error.set(err);
        status.set('error');
      }
      throw err;
    } finally {
      activeCount.update((n) => n - 1);
    }
  };

  return {
    isPending,
    lastResult: lastResult.asReadonly(),
    error: error.asReadonly(),
    status: status.asReadonly(),
    fire: (...[args]: CallArgs<TArgs>): void => {
      if (engine.isServer) return;
      // Safe: zero-arg calls pass `undefined` as `void`, which matches `TArgs`.
      void execute(args as TArgs).catch(() => {
        // Error is already captured on `error` and `status` by `execute`.
      });
    },
    fireAsync: (...[args]: CallArgs<TArgs>): Promise<TData> => {
      if (engine.isServer) return new Promise<TData>(() => undefined);
      // Safe: zero-arg calls pass `undefined` as `void`, which matches `TArgs`.
      return execute(args as TArgs);
    },
    reset: (): void => {
      latestCallId++;
      status.set('idle');
      lastResult.set(undefined);
      error.set(undefined);
    },
  };
}
