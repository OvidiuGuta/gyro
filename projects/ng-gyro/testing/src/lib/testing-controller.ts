import {
  inject,
  Injectable,
  makeEnvironmentProviders,
  type EnvironmentProviders,
} from '@angular/core';
import {
  ɵGYRO_HANDLER_INTERCEPTOR,
  type ActionDefinition,
  type MutationDefinition,
  type QueryDefinition,
  type ɵGyroHandlerInterceptor,
} from 'ng-gyro';
import {
  canonicalArgsKey,
  createTestCall,
  type MatchPredicate,
  type TestCall,
} from './test-call';

/** Any Gyro query, mutation, or action definition. */
type AnyDefinition<TArgs, TData> =
  | QueryDefinition<TArgs, TData>
  | MutationDefinition<TArgs, TData>
  | ActionDefinition<TArgs, TData>;

interface PendingEntry {
  readonly def: object;
  readonly call: TestCall<unknown, unknown>;
}

/** Internal `ɵGyroHandlerInterceptor` capturing every unstubbed call as a pending `TestCall`. */
@Injectable()
class TestingInterceptor implements ɵGyroHandlerInterceptor {
  readonly pending: PendingEntry[] = [];

  execute(def: object, args: unknown, ctx: { readonly signal: AbortSignal }): Promise<unknown> {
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
  return canonicalArgsKey(entry.call.args) === canonicalArgsKey(matcher);
}

/** Controls intercepted Gyro calls in `TestBed` tests. */
@Injectable()
export class GyroTestingController {
  private readonly interceptor = inject(TestingInterceptor);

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

/** Enables Gyro handler interception for the active `TestBed` root injector. */
export function provideGyroTesting(): EnvironmentProviders {
  return makeEnvironmentProviders([
    TestingInterceptor,
    { provide: ɵGYRO_HANDLER_INTERCEPTOR, useExisting: TestingInterceptor },
    GyroTestingController,
  ]);
}
