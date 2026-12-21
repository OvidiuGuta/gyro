import { validate } from './schema-validation';
import type { StandardSchemaV1 } from './standard-schema';

/** Minimal structural subscription returned by a `Subscribable`, matching RxJS `Unsubscribable`. */
export interface Unsubscribable {
  unsubscribe(): void;
}

/** Minimal structural observer passed to `Subscribable.subscribe`. */
export interface Observer<T> {
  next: (value: T) => void;
  error: (err: unknown) => void;
  complete: () => void;
}

/**
 * Minimal structural observable accepted by handlers — e.g. Angular `HttpClient` `Observable<T>` —
 * without importing RxJS. Internal; not exported from `ng-gyro`.
 */
export interface Subscribable<T> {
  subscribe(observer: Observer<T>): Unsubscribable;
}

/** What a query, mutation, or action handler may return. */
export type HandlerResult<T> = Promise<T> | Subscribable<T>;

/**
 * Extracts the resolved or emitted value type from a `Promise` or structural `Subscribable`.
 * Matches RxJS `Observable.subscribe`'s callback overload before the observer-object form because
 * TypeScript infers conditional types against an overloaded method's last signature.
 */
export type InferHandlerResult<TReturn> =
  TReturn extends Promise<infer T>
    ? T
    : TReturn extends { subscribe(next?: ((value: infer T) => void) | null): Unsubscribable }
      ? T
      : TReturn extends Subscribable<infer T>
        ? T
        : never;

function isSubscribable<T>(value: HandlerResult<T>): value is Subscribable<T> {
  return (
    typeof value === 'object' &&
    value !== null &&
    'subscribe' in value &&
    typeof value.subscribe === 'function'
  );
}

/**
 * Bridges a `Subscribable<T>` to a `Promise<T>` with first-value semantics and `AbortSignal`
 * unsubscription. `Promise<T>` values pass through untouched.
 */
function toPromise<T>(result: HandlerResult<T>, signal: AbortSignal): Promise<T> {
  if (!isSubscribable(result)) {
    return result;
  }
  if (signal.aborted) {
    return Promise.reject(signal.reason);
  }
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    let shouldUnsubscribe = false;
    let subscription: Unsubscribable | undefined;

    const cleanup = () => {
      signal.removeEventListener('abort', onAbort);
    };

    const onAbort = () => {
      if (settled) return;
      settled = true;
      shouldUnsubscribe = true;
      subscription?.unsubscribe();
      reject(signal.reason);
    };

    signal.addEventListener('abort', onAbort, { once: true });

    try {
      subscription = result.subscribe({
        next: (value) => {
          if (settled) return;
          settled = true;
          shouldUnsubscribe = true;
          cleanup();
          subscription?.unsubscribe();
          resolve(value);
        },
        error: (err) => {
          if (settled) return;
          settled = true;
          cleanup();
          reject(err);
        },
        complete: () => {
          if (settled) return;
          settled = true;
          cleanup();
          reject(new Error('Subscribable completed without emitting a value'));
        },
      });
    } catch (err) {
      if (!settled) {
        settled = true;
        cleanup();
        reject(err);
      }
      return;
    }

    if (shouldUnsubscribe) {
      subscription.unsubscribe();
    }
  });
}

/**
 * Wraps a definition's `handler` so both `Promise` and `Subscribable` returns settle as a
 * `Promise` wired to `ctx.signal`, then runs optional Standard Schema validation.
 */
export function wrapHandler<TArgs, TContext extends { readonly signal: AbortSignal }, TResult>(
  handler: (args: TArgs, ctx: TContext) => HandlerResult<TResult>,
  schema: StandardSchemaV1 | undefined,
): (args: TArgs, ctx: TContext) => Promise<unknown> {
  return async (args, ctx) => {
    const value = await toPromise(handler(args, ctx), ctx.signal);
    return schema ? validate(schema, value) : value;
  };
}
