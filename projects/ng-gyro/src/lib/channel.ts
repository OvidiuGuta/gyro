import type { QueryDataUpdater, QueryDefinition } from './query';
import type { Tag } from './tag';

declare const channelEventBrand: unique symbol;

/** Default fixed-window coalescing duration in milliseconds for channel invalidations. */
const DEFAULT_COALESCE_MS = 50;

/** Controls handed to a channel's `connect` callback to push events or signal reconnect catch-up. */
export interface ChannelControls<TEvent> {
  /** Dispatches one transport event into the channel's `onEvent` handler. */
  emit(event: TEvent): void;
  /** Signals that the underlying transport reconnected and should run catch-up invalidation. */
  reconnect(): void;
}

/** Gyro operations handed to a channel's `onEvent` handler. */
export interface ChannelEventContext {
  /** Queues tag invalidation through this channel's fixed-window coalescer (`coalesceMs`). */
  invalidate(...tags: readonly Tag[]): void;
  /** Synchronously writes or updates cached data for a zero-arg query immediately (bypassing `coalesceMs`). */
  setQueryData<TData>(
    def: QueryDefinition<void, TData>,
    updater: QueryDataUpdater<NoInfer<TData>>,
  ): void;
  /** Synchronously writes or updates cached data for a parameterized query immediately (bypassing `coalesceMs`). */
  setQueryData<TArgs, TData>(
    def: QueryDefinition<TArgs, TData>,
    args: NoInfer<TArgs>,
    updater: QueryDataUpdater<NoInfer<TData>>,
  ): void;
}

/** What a Setup Factory returns, and what `defineChannel` takes directly when nothing needs injecting. */
interface ChannelConfig<TEvent> {
  /** Opens the transport connection and optionally returns a cleanup callback invoked on disconnect. */
  readonly connect: (controls: ChannelControls<TEvent>) => void | (() => void);
  /** Maps each emitted transport event into Gyro `ctx.invalidate` or `ctx.setQueryData` calls. */
  readonly onEvent: (event: TEvent, ctx: ChannelEventContext) => void;
  /** Fixed coalescing batch window in milliseconds; defaults to `50`; `<= 0` or non-finite flushes synchronously. */
  readonly coalesceMs?: number;
  /** Tags invalidated when `reconnect()` is signaled; when omitted, reconnect invalidates all cached entries. */
  readonly reconnectTags?: readonly Tag[];
}

/** A channel definition's resolved config after its Setup Factory has run. */
export interface ResolvedChannel {
  readonly connect: (controls: ChannelControls<unknown>) => void | (() => void);
  readonly onEvent: (event: unknown, ctx: ChannelEventContext) => void;
  /** Normalized coalescing window in milliseconds (`0` means flush synchronously). */
  readonly coalesceMs: number;
  /** Tags to invalidate on `reconnect()`, or `undefined` to invalidate all cached entries. */
  readonly reconnectTags: readonly Tag[] | undefined;
}

/**
 * A transport-agnostic Change Channel definition, identified by the object `defineChannel` returns.
 * Carries `TEvent` contravariantly so any `ChannelDefinition<TEvent>` is assignable to `ChannelDefinition<never>`.
 */
export interface ChannelDefinition<TEvent = unknown> {
  /** Phantom contravariant type carrier preserving `TEvent` for inference without breaking `ChannelDefinition<never>[]`. */
  readonly [channelEventBrand]?: (event: TEvent) => void;
  /**
   * The Setup Factory. The engine runs it in its root injection context, once per root injector
   * on first channel activation, and keeps the result beside that injector's cache.
   */
  readonly setup: () => ResolvedChannel;
}

/** Normalizes `coalesceMs`: `undefined` defaults to 50ms; non-positive or non-finite values flush synchronously (`0`). */
function normalizeCoalesceMs(ms: number | undefined): number {
  if (ms === undefined) return DEFAULT_COALESCE_MS;
  return Number.isFinite(ms) && ms > 0 ? ms : 0;
}

/**
 * Declares a transport-agnostic Change Channel separating transport wiring (`connect`) from Gyro
 * event mapping (`onEvent`).
 * Takes the config directly, or a Setup Factory returning it (`defineChannel(() => { const cfg =
 * inject(Config); return { connect, onEvent }; })`) which runs lazily, once per root injector, on
 * first channel activation.
 * Event types can be supplied explicitly (`defineChannel<MyEvent>(...)`) or inferred left-to-right
 * from whichever of `connect` or `onEvent` is annotated first.
 * Register channels at the application root with `provideGyro({ channels: [...] })`.
 */
export function defineChannel<TEvent>(config: ChannelConfig<TEvent>): ChannelDefinition<TEvent>;
export function defineChannel<TEvent>(
  factory: () => ChannelConfig<TEvent>,
): ChannelDefinition<TEvent>;
export function defineChannel<TEvent>(
  config: ChannelConfig<TEvent> | (() => ChannelConfig<TEvent>),
): ChannelDefinition<TEvent> {
  return {
    setup: () => {
      const { connect, onEvent, coalesceMs, reconnectTags } =
        typeof config === 'function' ? config() : config;
      return {
        // Safe: `QueryEngine` routes events only from this channel's own `controls.emit` (or typed
        // `TestChannel<TEvent>` controls in `ng-gyro/testing`) directly into its matching `onEvent`.
        connect: connect as (controls: ChannelControls<unknown>) => void | (() => void),
        onEvent: onEvent as (event: unknown, ctx: ChannelEventContext) => void,
        coalesceMs: normalizeCoalesceMs(coalesceMs),
        reconnectTags,
      };
    },
  };
}
