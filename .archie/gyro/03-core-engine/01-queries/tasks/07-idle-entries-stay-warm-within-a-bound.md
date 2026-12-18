# 07 — Idle entries stay warm, within a bound

**Epic:** 3.1
**Status:** todo
**Label:** ready-for-agent
**Blocked by:** #2
**Integration:** deferred to #9
**Builds:** Data: the LRU idle set capped at `maxIdleEntries` (default 100), eviction removing the entry and its Tag Index records, `0` keeping no idle entries. Contract: `provideGyro({ maxIdleEntries? })` returning `EnvironmentProviders`, `GyroConfig`, `ctx` as `{ signal: AbortSignal }`. The Spec's decision that a fetch whose last subscriber leaves still finishes and fills the cache.

**Demoable outcome:** Unsubscribed queries stay cached up to the configured bound, and the least recently used one is dropped beyond it.

- [ ] An entry whose last subscriber leaves stays cached: subscribing again shows its data with no request.
- [ ] With `provideGyro({ maxIdleEntries: n })`, the idle entry used least recently is evicted when an n+1th entry goes idle, and subscribing to it again fetches.
- [ ] An entry with a subscriber is never evicted, whatever the bound.
- [ ] `maxIdleEntries: 0` drops every entry as soon as its last subscriber leaves.
- [ ] A fetch whose last subscriber leaves mid-flight still completes, and its result is cached.
- [ ] The handler receives an `AbortSignal` on `ctx.signal`.
