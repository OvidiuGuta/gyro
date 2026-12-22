# 01 — Direct cache writes (`setQueryData`)

**Epic:** 5.2
**Status:** todo
**Label:** ready-for-agent
**Blocked by:** None — can start immediately
**Integration:** deferred to #5
**Builds:** `QueryDataUpdater<TData>` and typed zero-arg and parameterized `setQueryData` overloads on `GyroHandle` (`injectGyro()`), `QueryEngine` direct cache write mechanics (cold-entry seeding subject to `maxIdleEntries` LRU, `undefined` updater no-op, synchronous write without re-running `query.schema`, aborting and superseding older in-flight fetches, bumping `serverVersion`, clearing `stale`/`error`/`pendingRefetch`, setting `status` to `'success'`, and resetting active poll timers), and raising core `ng-gyro`'s `size-limit` budget from `4 kB` to `5 kB` gzip

**Demoable outcome:** Calling `injectGyro().setQueryData` updates zero-arg and parameterized queries synchronously with full type inference — supporting both direct values and `(prev) => next | undefined` updaters, seeding cold entries within the LRU bound, safely aborting and superseding older in-flight fetches, and resetting active poll countdowns.

- [ ] `injectGyro().setQueryData` supports both zero-arg queries (`setQueryData(def, valueOrUpdater)`) and parameterized queries (`setQueryData(def, args, valueOrUpdater)`) with full TypeScript inference on `args` and `data`, updating mounted subscribers' reactive signals synchronously with zero network refetches.
- [ ] Passing a direct value or an updater returning a non-`undefined` value for a cold (uncached) `(query, args)` entry seeds a warm idle Cache Entry in `status: 'success'` (subject to `maxIdleEntries` LRU eviction), so a subsequent subscriber reads it immediately with zero fetch.
- [ ] Passing an updater `(prev) => next | undefined` that returns `undefined` is a complete no-op: cold entries are not created or added to the LRU cache, and existing cached entries keep their previous `serverData`, `status`, `error`, and `serverVersion` unchanged.
- [ ] `setQueryData` applies synchronously without re-running `query.schema`, updates `serverData`, increments `serverVersion`, clears `stale` and `error`, sets `status` to `'success'`, and resets any active poll timer countdown from the write timestamp.
- [ ] When a fetch is already in flight on the target Cache Entry, `setQueryData` aborts and supersedes that fetch immediately (`isFetching` becomes `false`, `pendingRefetch` is cleared, and the superseded fetch's late success or rejection never overwrites `serverData`, `error`, `status`, or poll timing), while any subsequent invalidation after the write still triggers a fresh fetch normally.
- [ ] Core `ng-gyro`'s `size-limit` budget is updated to `5 kB` gzip, and `ng-gyro` stays RxJS-free, zoneless, and within its `5 kB` gzip budget.
