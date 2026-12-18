# 07 — Idle entries stay warm, within a bound

**Epic:** 3.1
**Status:** done
**Label:** ready-for-agent
**Blocked by:** #2
**Integration:** deferred to #9
**Builds:** Data: the LRU idle set capped at `maxIdleEntries` (default 100), eviction removing the entry and its Tag Index records, `0` keeping no idle entries. Contract: `provideGyro({ maxIdleEntries? })` returning `EnvironmentProviders`, `GyroConfig`, `ctx` as `{ signal: AbortSignal }`. The Spec's decision that a fetch whose last subscriber leaves still finishes and fills the cache.

**Demoable outcome:** Unsubscribed queries stay cached up to the configured bound, and the least recently used one is dropped beyond it.

- [x] An entry whose last subscriber leaves stays cached: subscribing again shows its data with no request.
- [x] With `provideGyro({ maxIdleEntries: n })`, the idle entry used least recently is evicted when an n+1th entry goes idle, and subscribing to it again fetches.
- [x] An entry with a subscriber is never evicted, whatever the bound.
- [x] `maxIdleEntries: 0` drops every entry as soon as its last subscriber leaves.
- [x] A fetch whose last subscriber leaves mid-flight still completes, and its result is cached.
- [x] The handler receives an `AbortSignal` on `ctx.signal`.

## Proof

_Built on:_ 1b5e0d4

- An entry whose last subscriber leaves stays cached; subscribing again shows its data with no request — test: `projects/ng-gyro/src/lib/inject-query.spec.ts` › `injectQuery` › `fetches nothing when a component remounts on a cached entry`, passing.
- With `provideGyro({ maxIdleEntries: n })`, the least recently used idle entry is evicted at n+1 and refetches when used again — test: `projects/ng-gyro/src/lib/inject-query.spec.ts` › `idle entries` › `evicts the idle entry used least recently once the bound is passed, and fetches it again`, `keeps 100 idle entries when no bound is configured` and `keeps an idle entry a component moves back to while the set is full, shared with the next subscriber`, passing.
- An entry with a subscriber is never evicted, whatever the bound — test: `projects/ng-gyro/src/lib/inject-query.spec.ts` › `idle entries` › `never evicts an entry that has a subscriber, whatever the bound`, passing.
- `maxIdleEntries: 0` drops every entry as soon as its last subscriber leaves — test: `projects/ng-gyro/src/lib/inject-query.spec.ts` › `idle entries` › `drops every entry as soon as its last subscriber leaves when the bound is 0` and `lands the late result of an entry evicted mid-fetch nowhere, leaving the newer entry for its args alone`, passing.
- A fetch whose last subscriber leaves mid-flight still completes and is cached — test: `projects/ng-gyro/src/lib/inject-query.spec.ts` › `idle entries` › `keeps an entry fetching when its last subscriber leaves, caching its result for the next one`, passing.
- The handler receives an `AbortSignal` on `ctx.signal` — test: `projects/ng-gyro/src/lib/inject-query.spec.ts` › `injectQuery` › `calls the handler with no args and a context carrying an AbortSignal`, passing.
