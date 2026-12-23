import {
  computed,
  DestroyRef,
  effect,
  inject,
  linkedSignal,
  signal,
  untracked,
} from '@angular/core';
import type { CacheEntry } from './cache-entry';
import type { CacheableDefinition } from './paginated-query';
import type { PollIntervalInput, QueryOptions, QueryRef } from './query';
import { QueryEngine } from './query-engine';

/** Passed as args to hold a query back until its args exist; its ref reports `status` `idle`. */
export const SKIP: unique symbol = Symbol('SKIP');

/**
 * What `injectQuery` and `injectPaginatedQuery` share: follows the args to their Cache Entry and
 * holds a subscription on it until the injection context is destroyed. Takes what they take, and
 * returns the ref's common members with what a paginated ref builds the rest from.
 */
export function injectEntry<TArgs, TData>(
  def: CacheableDefinition<TArgs, TData>,
  argsOrOptions?: (() => TArgs | typeof SKIP) | QueryOptions,
  maybeOptions?: QueryOptions,
) {
  const hasArgs = typeof argsOrOptions === 'function';
  // Safe: only the zero-arg overload omits `args`, and its args are `void`.
  const args: () => TArgs | typeof SKIP = hasArgs ? argsOrOptions : () => undefined as TArgs;
  const options: QueryOptions | undefined = hasArgs ? maybeOptions : argsOrOptions;
  const engine = inject(QueryEngine);
  const subscriber = {};
  const pollOption = options?.pollIntervalMs;
  const readPollOption = (): PollIntervalInput =>
    typeof pollOption === 'function' ? pollOption() : pollOption;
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

  // The current entry or, while it has no data, the last one that had some, unless `reset()` ran
  // since. The source before this one is checked too, as its data may have landed after this last ran.
  const lastWithData = linkedSignal<
    { current: CacheEntry<TData> | undefined; epoch: number },
    CacheEntry<TData> | undefined
  >({
    source: () => ({ current: entry(), epoch: engine.epoch() }),
    computation: ({ current, epoch }, last) => {
      const kept = last?.source.epoch === epoch ? [last.source.current, last.value] : [];
      return current && [current, ...kept].find((e) => e?.data() !== undefined);
    },
  });
  // The entry whose data shows.
  const shown = options?.keepPreviousData
    ? computed(() => {
        // Read whatever the status, so it follows every entry the args move to.
        const kept = lastWithData();
        const current = entry();
        return current?.status() === 'pending' ? kept : current;
      })
    : entry;

  // The entry the effect holds a subscription on.
  let subscribed: CacheEntry<TData> | undefined;
  const syncSubscription = (
    current: CacheEntry<TData> | undefined,
    pollIntervalMs: PollIntervalInput,
  ) => {
    if (current !== subscribed) {
      if (current) engine.subscribe(current, subscriber, pollIntervalMs);
      if (subscribed) engine.unsubscribe(subscribed, subscriber);
      subscribed = current;
    } else if (current) {
      engine.updatePollInterval(current, subscriber, pollIntervalMs);
    }
    releaseLookups(current);
  };

  // An effect, not an eager call: a signal input cannot be read until the inputs are set.
  // It subscribes the new entry before unsubscribing the old one and releasing the rest, so the
  // current entry is never idle in between, and no eviction reaches it, whatever the bound.
  effect(() => {
    // Read here as well, so an entry counts as shown even if the app never read its data.
    shown();
    syncSubscription(entry(), readPollOption());
  });
  // Also covers a ref destroyed before its first render, whose lookups the effect never saw.
  inject(DestroyRef).onDestroy(() => {
    destroyed = true;
    if (subscribed) engine.unsubscribe(subscribed, subscriber);
    releaseLookups();
  });

  /**
   * The current entry, to act on, subscribed first if the effect has not caught up with the args.
   * `undefined` when there is none, or once the ref is destroyed.
   */
  const liveEntry = () => {
    const current = destroyed ? undefined : untracked(entry);
    if (current && current !== subscribed) syncSubscription(current, untracked(readPollOption));
    return current;
  };

  const data = computed(() => shown()?.data());
  const isFetching = computed(() => entry()?.isFetching() ?? false);

  const ref: QueryRef<TData> = {
    data,
    error: computed(() => entry()?.error()),
    status: computed(() => entry()?.status() ?? 'idle'),
    isLoading: computed(() => isFetching() && data() === undefined),
    isFetching,
    invalidate: () => {
      if (destroyed) return;
      untracked(() => {
        const epoch = engine.epoch();
        if (epoch === attachedEpoch) return;
        const value = currentArgs();
        if (value === SKIP) return;
        attachedEpoch = epoch;
        lastArgs = value;
        hasLastArgs = true;
        reattach.update((n) => n + 1);
      });
      const before = subscribed;
      const current = liveEntry();
      // Subscribing it just now fetched it if it needed to.
      if (current && current === before) engine.invalidateEntry(current);
    },
  };
  return { engine, ref, entry, shown, liveEntry };
}
