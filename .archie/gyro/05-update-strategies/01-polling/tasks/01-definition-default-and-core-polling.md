# 01 — Definition default polling and fixed-delay lifecycle

**Epic:** 5.1
**Status:** todo
**Label:** ready-for-agent
**Blocked by:** None — can start immediately
**Integration:** deferred to #4
**Builds:** Optional `pollIntervalMs?: number` on `defineQuery` (both direct config objects and Setup Factories), non-positive/non-finite normalization to disabled, and core per-`CacheEntry` polling in `QueryEngine` (`lastSettledAt` tracking, fixed-delay scheduling, non-trailing in-flight coalescing, error recovery, immediate teardown at zero subscribers / `evict()` / `reset()`, and SSR no-op)

**Demoable outcome:** A query configured with `pollIntervalMs` on `defineQuery` automatically refetches on a fixed-delay cadence while subscribed, resets its countdown after mutation or manual invalidations, coalesces non-trailing when a fetch is already in flight, keeps polling after errors, stops immediately when unsubscribed or reset, and does nothing on SSR.

- [ ] A Query Definition configured with a positive finite `pollIntervalMs` (via direct config or Setup Factory) automatically refetches on that fixed-delay interval after each fetch settles while at least one subscriber is active.
- [ ] Non-positive (`<= 0`) or non-finite (`NaN`, `Infinity`) `pollIntervalMs` values on `defineQuery` are treated as disabled with no timer scheduled and no error thrown.
- [ ] Polling cadence is measured from the last fetch settlement (`lastSettledAt`), so slow responses never bunch up ticks and any completed mutation tag Invalidation or manual `invalidate()` resets the countdown to a full interval.
- [ ] A poll tick arriving while a fetch is already in flight coalesces without queueing a Trailing Refetch.
- [ ] When a polled fetch fails with a handler rejection or `SchemaValidationError`, polling continues on the same interval and recovers automatically once a subsequent fetch succeeds.
- [ ] Dropping to zero active subscribers, entry eviction, or calling `injectGyro().reset()` stops the entry's poll timer immediately so no background or post-reset fetches occur.
- [ ] On the server platform (SSR), no poll timers are scheduled and no fetches run.
- [ ] Core `ng-gyro` stays RxJS-free, zoneless, and within its 4 kB gzip size budget.
