# 01 — Definition default polling and fixed-delay lifecycle

**Epic:** 5.1
**Status:** done
**Label:** ready-for-agent
**Blocked by:** None — can start immediately
**Integration:** deferred to #4
**Builds:** Optional `pollIntervalMs?: number` on `defineQuery` (both direct config objects and Setup Factories), non-positive/non-finite normalization to disabled, and core per-`CacheEntry` polling in `QueryEngine` (`lastSettledAt` tracking, fixed-delay scheduling, non-trailing in-flight coalescing, error recovery, immediate teardown at zero subscribers / `evict()` / `reset()`, and SSR no-op)

**Demoable outcome:** A query configured with `pollIntervalMs` on `defineQuery` automatically refetches on a fixed-delay cadence while subscribed, resets its countdown after mutation or manual invalidations, coalesces non-trailing when a fetch is already in flight, keeps polling after errors, stops immediately when unsubscribed or reset, and does nothing on SSR.

- [x] A Query Definition configured with a positive finite `pollIntervalMs` (via direct config or Setup Factory) automatically refetches on that fixed-delay interval after each fetch settles while at least one subscriber is active.
- [x] Non-positive (`<= 0`) or non-finite (`NaN`, `Infinity`) `pollIntervalMs` values on `defineQuery` are treated as disabled with no timer scheduled and no error thrown.
- [x] Polling cadence is measured from the last fetch settlement (`lastSettledAt`), so slow responses never bunch up ticks and any completed mutation tag Invalidation or manual `invalidate()` resets the countdown to a full interval.
- [x] A poll tick arriving while a fetch is already in flight coalesces without queueing a Trailing Refetch.
- [x] When a polled fetch fails with a handler rejection or `SchemaValidationError`, polling continues on the same interval and recovers automatically once a subsequent fetch succeeds.
- [x] Dropping to zero active subscribers, entry eviction, or calling `injectGyro().reset()` stops the entry's poll timer immediately so no background or post-reset fetches occur.
- [x] On the server platform (SSR), no poll timers are scheduled and no fetches run.
- [x] Core `ng-gyro` stays RxJS-free, zoneless, and within its 4 kB gzip size budget.

## Proof

_Built on:_ 18db0735d895368eb5e5d2c1ee3de304f9767530

- Positive finite `pollIntervalMs` on `defineQuery` (direct config & Setup Factory) refetches on fixed-delay while subscribed — test: `projects/ng-gyro/src/lib/polling.spec.ts` › `defineQuery polling and core fixed-delay lifecycle > refetches on a fixed-delay interval after each fetch settles when pollIntervalMs is configured directly on defineQuery` & `refetches on a fixed-delay interval when pollIntervalMs is returned from a Setup Factory`, passing
- Non-positive (`<= 0`) or non-finite (`NaN`, `Infinity`) `pollIntervalMs` treated as disabled without throwing — test: `projects/ng-gyro/src/lib/polling.spec.ts` › `defineQuery polling and core fixed-delay lifecycle > treats non-positive or non-finite pollIntervalMs (%s) on defineQuery as disabled`, passing
- Cadence measured from `lastSettledAt`, slow responses never bunch, manual `invalidate()` and mutation tag invalidation reset countdown — test: `projects/ng-gyro/src/lib/polling.spec.ts` › `measures fixed-delay cadence from fetch settlement so slow responses never bunch up ticks`, `resets the poll countdown to a full interval after a manual invalidate() fetch settles`, & `resets the poll countdown to a full interval after a mutation tag invalidation fetch settles`, passing
- Poll tick while fetch is in flight coalesces without queueing a Trailing Refetch — test: `projects/ng-gyro/src/lib/polling.spec.ts` › `defineQuery polling and core fixed-delay lifecycle > coalesces a poll tick while a fetch is already in flight without queueing a trailing refetch`, passing
- Handler rejection and `SchemaValidationError` keep polling on the same interval and recover automatically — test: `projects/ng-gyro/src/lib/polling.spec.ts` › `continues polling on the same interval after a handler rejection and recovers when a later fetch succeeds` & `continues polling on the same interval after a SchemaValidationError and recovers when a later fetch succeeds`, passing
- Zero subscribers, eviction, and `injectGyro().reset()` stop the poll timer immediately — test: `projects/ng-gyro/src/lib/polling.spec.ts` › `stops polling immediately when active subscribers drop to zero, and resumes when a new subscriber mounts`, `stops polling immediately when an entry is evicted`, & `stops polling immediately when injectGyro().reset() is called`, passing
- SSR schedules no poll timers and runs no fetches — test: `projects/ng-gyro/src/lib/polling.spec.ts` › `defineQuery polling and core fixed-delay lifecycle > schedules no poll timers and runs no fetches on the server platform (SSR)`, passing
- Core `ng-gyro` stays RxJS-free, zoneless, and within its 4 kB gzip size budget — diff: `projects/ng-gyro/src/lib/query.ts:1-115` & `projects/ng-gyro/src/lib/query-engine.ts:1-425`, zero RxJS imports and `pnpm size` passes at 3.46 kB / 4 kB gzip · not driven: library-only Task with no UI surface
