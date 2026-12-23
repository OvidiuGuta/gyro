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
import type { PollIntervalInput, QueryDefinition, QueryOptions, QueryRef } from './query';
import { QueryEngine } from './query-engine';

/** Passed as args to hold a query back until its args exist; its ref reports `status` `idle`. */
export const SKIP: unique symbol = Symbol('SKIP');

/**
 * Reads a query as signals. A zero-arg query takes no args, `injectQuery(tasks.list, options?)`;
 * any other (or a zero-arg query using `SKIP`) takes a function or signal of its args,
 * `injectQuery(tasks.byId, this.id, options?)`, or `SKIP`.
 * Optional `options` configure per-subscriber behavior such as static or reactive `pollIntervalMs`
 * (`false` disables polling, `undefined` inherits the definition default).
 * When the args change in value the ref moves to their entry: empty and loading, or at once
 * if already cached. With `keepPreviousData` it shows the last data until the new args load.
 * Must run in an injection context; the subscription is released when that context is destroyed.
 * Needs no provider: the cache lives in the root injector.
 */
export function injectQuery<TData>(
  def: QueryDefinition<void, TData>,
  options?: QueryOptions,
): QueryRef<TData>;
export function injectQuery<TArgs, TData>(
  def: QueryDefinition<TArgs, TData>,
  args: () => NoInfer<TArgs> | typeof SKIP,
  options?: QueryOptions,
): QueryRef<TData>;
export function injectQuery<TArgs, TData>(
  def: QueryDefinition<TArgs, TData>,
  argsOrOptions?: (() => TArgs | typeof SKIP) | QueryOptions,
  maybeOptions?: QueryOptions,
): QueryRef<TData> {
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

  const data = computed(() => shown()?.data());
  const isFetching = computed(() => entry()?.isFetching() ?? false);

  return {
    data,
    error: computed(() => entry()?.error()),
    status: computed(() => entry()?.status() ?? 'idle'),
    isLoading: computed(() => isFetching() && data() === undefined),
    isFetching,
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
        syncSubscription(current, untracked(readPollOption));
      } else {
        engine.invalidateEntry(current);
      }
    },
  };
}
