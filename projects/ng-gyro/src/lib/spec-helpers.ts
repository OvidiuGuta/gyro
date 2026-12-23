import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { type GyroHandle, injectGyro } from './inject-gyro';
import { injectMutation } from './inject-mutation';
import { injectPaginatedQuery } from './inject-paginated-query';
import { injectQuery, type SKIP } from './inject-query';
import type { MutationDefinition } from './mutation';
import { definePaginatedQuery, type PaginatedQueryDefinition } from './paginated-query';
import { defineQuery, type QueryDefinition, type QueryOptions } from './query';
import type { QueryTag, Tag } from './tag';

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

/** Obtains a `GyroHandle` in the current TestBed root injector. */
export function getGyro(): GyroHandle {
  return TestBed.runInInjectionContext(() => injectGyro());
}

/** Lets every settlement already under way finish. */
export function settled() {
  return new Promise((done) => setTimeout(done));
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

/** Mounts a host component holding `injectMutation(def)`, returning its fixture and ref. */
export function mountMutation<TArgs, TData>(def: MutationDefinition<TArgs, TData>) {
  @Component({ selector: 'lib-mutation-host', template: '' })
  class Host {
    readonly mutation = injectMutation(def);
  }
  const fixture = TestBed.createComponent(Host);
  fixture.detectChanges();
  return { fixture, ref: fixture.componentInstance.mutation };
}

/** Builds an args-taking query whose handler creates a controllable deferred per call. */
export function queuedQueryByArgs<TArgs, TData>(tags?: (args: TArgs) => readonly Tag[]) {
  const calls: ReturnType<typeof deferred<TData>>[] = [];
  const signals: AbortSignal[] = [];
  const handler = vi.fn((_args: TArgs, ctx: { signal: AbortSignal }) => {
    const call = deferred<TData>();
    calls.push(call);
    signals.push(ctx.signal);
    return call.promise;
  });
  return { query: defineQuery({ handler, tags }), handler, calls, signals };
}

/** Mounts a host component reading `def` with reactive args, returning its fixture, ref, args and setter. */
export function mountWithArgs<TArgs, TData>(
  def: QueryDefinition<TArgs, TData>,
  initial: NoInfer<TArgs> | typeof SKIP,
  options?: QueryOptions,
) {
  const args = signal<TArgs | typeof SKIP>(initial);
  @Component({ selector: 'lib-query-args-host', template: '' })
  class Host {
    readonly query = injectQuery(def, args, options);
  }
  const fixture = TestBed.createComponent(Host);
  fixture.detectChanges();
  const setArgs = (next: TArgs | typeof SKIP) => {
    args.set(next);
    fixture.detectChanges();
  };
  return { fixture, ref: fixture.componentInstance.query, args, setArgs };
}

/** A Page Result of `queuedPaginatedQuery`. */
export interface Letters {
  readonly items: readonly string[];
  readonly total?: number;
}

/**
 * Builds a query paginated by skip/take, two items a page, that a short page ends. Its handler
 * creates a controllable deferred per call and records the Page asked for.
 */
export function queuedPaginatedQuery<TArgs = void>(
  options: {
    readonly itemId?: (item: string) => unknown;
    readonly pollIntervalMs?: number;
    readonly tags?: readonly QueryTag<string[]>[];
  } = {},
) {
  const calls: ReturnType<typeof deferred<Letters>>[] = [];
  const pages: { skip: number; take: number }[] = [];
  const signals: AbortSignal[] = [];
  const query = definePaginatedQuery({
    ...options,
    firstPage: { skip: 0, take: 2 },
    handler: (_args: TArgs, { page, signal }) => {
      const call = deferred<Letters>();
      calls.push(call);
      pages.push(page);
      signals.push(signal);
      return call.promise;
    },
    items: ({ items }) => items,
    nextPage: ({ items }, { skip, take }) =>
      items.length < take ? undefined : { skip: skip + take, take },
  });
  return { query, calls, pages, signals };
}

/** Mounts a host component reading a paginated `def` with reactive args, as `mountWithArgs` does. */
export function mountPaginated<TArgs, TItem, TPage, TResult>(
  def: PaginatedQueryDefinition<TArgs, TItem, TPage, TResult>,
  initial: NoInfer<TArgs> | typeof SKIP,
  options?: QueryOptions,
) {
  const args = signal<TArgs | typeof SKIP>(initial);
  @Component({ selector: 'lib-paginated-query-host', template: '' })
  class Host {
    readonly query = injectPaginatedQuery(def, args, options);
  }
  const fixture = TestBed.createComponent(Host);
  fixture.detectChanges();
  const setArgs = (next: TArgs | typeof SKIP) => {
    args.set(next);
    fixture.detectChanges();
  };
  return { fixture, ref: fixture.componentInstance.query, args, setArgs };
}

/** A hand-crafted structural Subscribable the test drives by hand (no RxJS). */
export function controlledSubscribable<T>() {
  let activeObserver:
    { next: (value: T) => void; error: (err: unknown) => void; complete: () => void } | undefined;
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
