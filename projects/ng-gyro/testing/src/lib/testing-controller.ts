import {
  inject,
  Injectable,
  makeEnvironmentProviders,
  type EnvironmentProviders,
} from '@angular/core';
import {
  ɵcanonicalArgsKey,
  ɵGYRO_CHANNEL_INTERCEPTOR,
  ɵGYRO_HANDLER_INTERCEPTOR,
  type ActionDefinition,
  type ChannelDefinition,
  type MutationDefinition,
  type QueryDefinition,
  type ɵGyroHandlerInterceptor,
} from 'ng-gyro';
import { createTestCall, type MatchPredicate, type TestCall } from './test-call';
import { TestingChannelInterceptor, type TestChannel } from './test-channel';

/** Any Gyro query, mutation, or action definition. */
type AnyDefinition<TArgs, TData> =
  | QueryDefinition<TArgs, TData>
  | MutationDefinition<TArgs, TData>
  | ActionDefinition<TArgs, TData>;

/** Context handed to fake stub handlers and error factories. */
interface StubContext {
  readonly signal: AbortSignal;
}

/** Excludes function types so mismatched error factories cannot fall back to the static-value overload. */
type NonFunction<T> = T extends (...args: never[]) => unknown ? never : T;

/** Internal executor invoked by `TestingInterceptor` for a declaratively stubbed definition. */
type StubExecutor = (args: unknown, ctx: StubContext) => Promise<unknown>;

/** A declarative stub entry created by `stub()` or `stubError()` for `provideGyroTesting()`. */
export interface GyroStub {
  readonly def: object;
  readonly execute: StubExecutor;
}

interface PendingEntry {
  readonly def: object;
  readonly call: TestCall<unknown, unknown>;
}

function createValueExecutor(valueOrHandler: unknown): StubExecutor {
  return (args, ctx) => {
    if (typeof valueOrHandler !== 'function') {
      return Promise.resolve(valueOrHandler);
    }
    try {
      // Safe: callers pass a fake handler typed to match `def`'s `(args, ctx)` signature.
      return Promise.resolve(
        (valueOrHandler as (args: unknown, ctx: StubContext) => unknown)(args, ctx),
      );
    } catch (err) {
      return Promise.reject(err);
    }
  };
}

function createErrorExecutor(error: unknown): StubExecutor {
  return (args, ctx) => {
    if (typeof error !== 'function') {
      return Promise.reject(error);
    }
    try {
      // Safe: callers pass an error factory typed to match `def`'s `(args, ctx)` signature.
      return Promise.reject((error as (args: unknown, ctx: StubContext) => unknown)(args, ctx));
    } catch (err) {
      return Promise.reject(err);
    }
  };
}

/**
 * Creates a declarative stub for `def` resolving with a static value or fake handler result.
 * Pass to `provideGyroTesting(...stubs)`.
 */
export function stub<TData>(
  def: AnyDefinition<void, TData>,
  valueOrHandler: NoInfer<TData> | (() => NoInfer<TData> | Promise<NoInfer<TData>>),
): GyroStub;
export function stub<TArgs, TData>(
  def: AnyDefinition<TArgs, TData>,
  valueOrHandler:
    | NoInfer<TData>
    | ((args: NoInfer<TArgs>, ctx: StubContext) => NoInfer<TData> | Promise<NoInfer<TData>>),
): GyroStub;
export function stub(def: object, valueOrHandler: unknown): GyroStub {
  return { def, execute: createValueExecutor(valueOrHandler) };
}

/**
 * Creates a declarative error stub for `def` rejecting with `error` or the value returned by an error factory.
 * Pass to `provideGyroTesting(...stubs)`.
 */
export function stubError<TData>(def: AnyDefinition<void, TData>, error: () => unknown): GyroStub;
export function stubError<TArgs, TData>(
  def: AnyDefinition<TArgs, TData>,
  error: (args: NoInfer<TArgs>, ctx: StubContext) => unknown,
): GyroStub;
export function stubError<TArgs, TData, TError>(
  def: AnyDefinition<TArgs, TData>,
  error: NonFunction<TError>,
): GyroStub;
export function stubError(def: object, error: unknown): GyroStub {
  return { def, execute: createErrorExecutor(error) };
}

/** Internal `ɵGyroHandlerInterceptor` serving declarative stubs and capturing unstubbed calls as pending. */
class TestingInterceptor implements ɵGyroHandlerInterceptor {
  readonly stubs = new Map<object, StubExecutor>();
  readonly pending: PendingEntry[] = [];

  constructor(initialStubs: readonly GyroStub[] = []) {
    for (const entry of initialStubs) {
      this.stubs.set(entry.def, entry.execute);
    }
  }

  execute(def: object, args: unknown, ctx: StubContext): Promise<unknown> {
    const stubExecute = this.stubs.get(def);
    if (stubExecute !== undefined) {
      return stubExecute(args, ctx);
    }
    const { call, promise } = createTestCall<unknown, unknown>(args, ctx.signal);
    this.pending.push({ def, call });
    return promise;
  }
}

/** Matches a pending queue entry against a definition reference and optional args value or predicate. */
function matchesEntry<TArgs>(
  entry: PendingEntry,
  def: object,
  matcher: NoInfer<TArgs> | MatchPredicate<NoInfer<TArgs>> | undefined,
): boolean {
  if (entry.def !== def) return false;
  if (matcher === undefined) return true;
  if (typeof matcher === 'function') {
    // Safe: `entry.def === def` guarantees `entry.call.args` has `def`'s `TArgs` type.
    return (matcher as MatchPredicate<TArgs>)(entry.call.args as TArgs);
  }
  return ɵcanonicalArgsKey(entry.call.args) === ɵcanonicalArgsKey(matcher);
}

/** Controls intercepted Gyro calls and Change Channels in `TestBed` tests. */
@Injectable()
export class GyroTestingController {
  private readonly interceptor = inject(TestingInterceptor);
  private readonly channelInterceptor = inject(TestingChannelInterceptor);

  /** Registers or replaces a declarative stub for `def` at runtime. */
  stub<TData>(
    def: AnyDefinition<void, TData>,
    valueOrHandler: NoInfer<TData> | (() => NoInfer<TData> | Promise<NoInfer<TData>>),
  ): void;
  stub<TArgs, TData>(
    def: AnyDefinition<TArgs, TData>,
    valueOrHandler:
      | NoInfer<TData>
      | ((args: NoInfer<TArgs>, ctx: StubContext) => NoInfer<TData> | Promise<NoInfer<TData>>),
  ): void;
  stub(def: object, valueOrHandler: unknown): void {
    this.interceptor.stubs.set(def, createValueExecutor(valueOrHandler));
  }

  /** Registers or replaces a declarative error stub for `def` at runtime. */
  stubError<TData>(def: AnyDefinition<void, TData>, error: () => unknown): void;
  stubError<TArgs, TData>(
    def: AnyDefinition<TArgs, TData>,
    error: (args: NoInfer<TArgs>, ctx: StubContext) => unknown,
  ): void;
  stubError<TArgs, TData, TError>(
    def: AnyDefinition<TArgs, TData>,
    error: NonFunction<TError>,
  ): void;
  stubError(def: object, error: unknown): void {
    this.interceptor.stubs.set(def, createErrorExecutor(error));
  }

  /** Removes any declarative stub for `def` so subsequent calls are captured as pending. */
  clearStub<TArgs, TData>(def: AnyDefinition<TArgs, TData>): void {
    this.interceptor.stubs.delete(def);
  }

  /**
   * Drains and returns the single pending call matching `def` (and optional `match`).
   * Throws without modifying the queue if zero or more than one pending call matches.
   */
  expectOne<TArgs, TData>(
    def: AnyDefinition<TArgs, TData>,
    match?: NoInfer<TArgs> | MatchPredicate<NoInfer<TArgs>>,
  ): TestCall<TArgs, TData> {
    const matches = this.findMatches(def, match);
    if (matches.length !== 1) {
      const detail =
        matches.length === 0
          ? `found none (${this.interceptor.pending.length} other pending call(s) in queue)`
          : `found ${matches.length}`;
      throw new Error(`Expected one matching pending call, ${detail}.`);
    }
    this.removeEntries(new Set(matches));
    // Safe: the matched entry belongs to `def`, so its `TestCall` carries `def`'s `TArgs` and `TData`.
    return matches[0].call as TestCall<TArgs, TData>;
  }

  /** Drains and returns all pending calls matching `def` (and optional `match`) in FIFO order. */
  match<TArgs, TData>(
    def: AnyDefinition<TArgs, TData>,
    match?: NoInfer<TArgs> | MatchPredicate<NoInfer<TArgs>>,
  ): TestCall<TArgs, TData>[] {
    const matches = this.findMatches(def, match);
    if (matches.length > 0) {
      this.removeEntries(new Set(matches));
    }
    // Safe: every matched entry belongs to `def`, so its `TestCall` carries `def`'s `TArgs` and `TData`.
    return matches.map((entry) => entry.call as TestCall<TArgs, TData>);
  }

  /** Throws if any pending call matches `def` (and optional `match`), leaving the queue intact. */
  expectNone<TArgs, TData>(
    def: AnyDefinition<TArgs, TData>,
    match?: NoInfer<TArgs> | MatchPredicate<NoInfer<TArgs>>,
  ): void {
    const matches = this.findMatches(def, match);
    if (matches.length > 0) {
      throw new Error(`Expected no matching pending calls, found ${matches.length}.`);
    }
  }

  /**
   * Returns strict test controls for a Change Channel registered via `provideGyro({ channels })`.
   * Throws immediately if `def` is not registered.
   */
  channel<TEvent>(def: ChannelDefinition<TEvent>): TestChannel<TEvent> {
    return this.channelInterceptor.channel(def);
  }

  /** Throws if any unmatched pending call remains in the queue. */
  verify(): void {
    const remaining = this.interceptor.pending.length;
    if (remaining > 0) {
      throw new Error(`Expected no pending calls, found ${remaining} unmatched call(s).`);
    }
  }

  private findMatches<TArgs, TData>(
    def: AnyDefinition<TArgs, TData>,
    matcher: NoInfer<TArgs> | MatchPredicate<NoInfer<TArgs>> | undefined,
  ): PendingEntry[] {
    return this.interceptor.pending.filter((entry) => matchesEntry(entry, def, matcher));
  }

  private removeEntries(toRemove: ReadonlySet<PendingEntry>): void {
    const queue = this.interceptor.pending;
    let write = 0;
    for (const entry of queue) {
      if (!toRemove.has(entry)) {
        queue[write++] = entry;
      }
    }
    queue.length = write;
  }
}

/** Enables Gyro handler and Change Channel interception for the active `TestBed` root injector, with optional initial stubs. */
export function provideGyroTesting(...stubs: readonly GyroStub[]): EnvironmentProviders {
  return makeEnvironmentProviders([
    { provide: TestingInterceptor, useFactory: () => new TestingInterceptor(stubs) },
    { provide: ɵGYRO_HANDLER_INTERCEPTOR, useExisting: TestingInterceptor },
    TestingChannelInterceptor,
    { provide: ɵGYRO_CHANNEL_INTERCEPTOR, useExisting: TestingChannelInterceptor },
    GyroTestingController,
  ]);
}
