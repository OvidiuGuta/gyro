import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { injectQuery } from './inject-query';
import { defineQuery, type QueryDefinition } from './query';
import type { Tag } from './tag';

/** A promise the test settles by hand, to observe state while a call is in flight. */
export function deferred<T>() {
  // Safe: the Promise executor runs synchronously, so `resolve` and `reject` are assigned before return.
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Builds a zero-arg query whose handler creates a controllable deferred per call. */
export function queuedQuery<TData>(tags: readonly Tag[] = []) {
  const calls: ReturnType<typeof deferred<TData>>[] = [];
  const signals: AbortSignal[] = [];
  const handler = vi.fn((_args: unknown, ctx: { signal: AbortSignal }) => {
    const call = deferred<TData>();
    calls.push(call);
    signals.push(ctx.signal);
    return call.promise;
  });
  return { query: defineQuery({ handler, tags }), handler, calls, signals };
}

/** Mounts a host component reading a zero-arg query, returning its fixture and ref. */
export function mountQuery<TData>(def: QueryDefinition<void, TData>) {
  @Component({ selector: 'lib-query-host', template: '' })
  class Host {
    readonly query = injectQuery(def);
  }
  const fixture = TestBed.createComponent(Host);
  fixture.detectChanges();
  return { fixture, ref: fixture.componentInstance.query };
}

/** A hand-crafted structural Subscribable the test drives by hand (no RxJS). */
export function controlledSubscribable<T>() {
  let activeObserver:
    | { next: (value: T) => void; error: (err: unknown) => void; complete: () => void }
    | undefined;
  const unsubscribe = vi.fn();
  const subscribe = vi.fn(
    (observer: {
      next: (value: T) => void;
      error: (err: unknown) => void;
      complete: () => void;
    }) => {
      activeObserver = observer;
      return { unsubscribe };
    },
  );
  return {
    subscribable: { subscribe },
    subscribe,
    unsubscribe,
    next: (value: T) => activeObserver?.next(value),
    error: (err: unknown) => activeObserver?.error(err),
    complete: () => activeObserver?.complete(),
  };
}

/** A hand-crafted structural Subscribable that emits `value` synchronously inside `subscribe()`. */
export function syncSubscribable<T>(value: T) {
  const unsubscribe = vi.fn();
  return {
    subscribable: {
      subscribe(observer: {
        next: (value: T) => void;
        error: (err: unknown) => void;
        complete: () => void;
      }) {
        observer.next(value);
        return { unsubscribe };
      },
    },
    unsubscribe,
  };
}
