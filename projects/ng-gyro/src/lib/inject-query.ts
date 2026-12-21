import { computed, DestroyRef, effect, inject, signal, untracked } from '@angular/core';
import type { QueryDefinition, QueryRef } from './query';
import { type CacheEntry, QueryEngine } from './query-engine';

/** Passed as args to hold a query back until its args exist; its ref reports `status` `idle`. */
export const SKIP: unique symbol = Symbol('SKIP');

/**
 * Reads a query as signals. A zero-arg query takes no args, `injectQuery(tasks.list)`; any other
 * takes a function or signal of its args, `injectQuery(tasks.byId, this.id)`, or `SKIP`.
 * When the args change in value the ref moves to their entry: empty and loading, or at once
 * if already cached.
 * Must run in an injection context; the subscription is released when that context is destroyed.
 * Needs no provider: the cache lives in the root injector.
 */
export function injectQuery<TData>(def: QueryDefinition<void, TData>): QueryRef<TData>;
export function injectQuery<TArgs, TData>(
  def: QueryDefinition<TArgs, TData>,
  args: () => NoInfer<TArgs> | typeof SKIP,
): QueryRef<TData>;
export function injectQuery<TArgs, TData>(
  def: QueryDefinition<TArgs, TData>,
  // Safe: only the zero-arg overload omits args, and its args are `void`.
  args: () => TArgs | typeof SKIP = () => undefined as TArgs,
): QueryRef<TData> {
  const engine = inject(QueryEngine);
  // Every entry looked up since the effect last ran. The args can move on before it runs, and an
  // entry left unsubscribed is handed back so it still counts toward the idle bound.
  const lookedUp = new Set<CacheEntry<TData>>();
  const releaseLookups = (except?: CacheEntry<TData>) => {
    for (const left of lookedUp) if (left !== except) engine.release(left);
    lookedUp.clear();
  };
  const currentArgs = computed(args);
  const reattach = signal(0);
  let attachedEpoch = untracked(engine.epoch);
  let hasLastArgs = false;
  let lastArgs: TArgs | typeof SKIP | undefined;
  let destroyed = false;

  // Args equal in value resolve to the same entry object, so this changes only when they differ,
  // when the entry is evicted before the effect subscribes, or when `reset()` bumps the epoch.
  const entry = computed(() => {
    reattach();
    const epoch = engine.epoch();
    const current = currentArgs();
    const argsChanged = hasLastArgs && !Object.is(current, lastArgs);
    lastArgs = current;
    hasLastArgs = true;
    if (epoch !== attachedEpoch) {
      if (!argsChanged) return undefined;
      attachedEpoch = epoch;
    }
    if (current === SKIP) return undefined;
    const found = engine.entryFor(def, current);
    found.evicted();
    lookedUp.add(found);
    return found;
  });

  // The entry the effect holds a subscription on.
  let subscribed: CacheEntry<TData> | undefined;
  const syncSubscription = (current: CacheEntry<TData> | undefined) => {
    if (current !== subscribed) {
      if (current) engine.subscribe(current);
      if (subscribed) engine.unsubscribe(subscribed);
      subscribed = current;
    }
    releaseLookups(current);
  };

  // An effect, not an eager call: a signal input cannot be read until the inputs are set.
  // It subscribes the new entry before unsubscribing the old one and releasing the rest, so the
  // current entry is never idle in between, and no eviction reaches it, whatever the bound.
  effect(() => syncSubscription(entry()));
  // Also covers a ref destroyed before its first render, whose lookups the effect never saw.
  inject(DestroyRef).onDestroy(() => {
    destroyed = true;
    if (subscribed) engine.unsubscribe(subscribed);
    releaseLookups();
  });

  return {
    data: computed(() => entry()?.serverData()),
    error: computed(() => entry()?.error()),
    status: computed(() => entry()?.status() ?? 'idle'),
    isLoading: computed(() => {
      const current = entry();
      return !!current && current.isFetching() && current.serverData() === undefined;
    }),
    isFetching: computed(() => entry()?.isFetching() ?? false),
    invalidate: () => {
      if (destroyed) return;
      const current = untracked(() => {
        const epoch = engine.epoch();
        if (epoch !== attachedEpoch) {
          const value = currentArgs();
          if (value === SKIP) return undefined;
          attachedEpoch = epoch;
          lastArgs = value;
          hasLastArgs = true;
          reattach.update((n) => n + 1);
        }
        return entry();
      });
      if (!current) return;
      if (current !== subscribed) {
        syncSubscription(current);
      } else {
        engine.invalidateEntry(current);
      }
    },
  };
}
