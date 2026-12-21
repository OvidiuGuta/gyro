# 01 — Tag invalidation and Trailing Refetch

**Epic:** 3.2
**Status:** done
**Label:** ready-for-agent
**Blocked by:** None — can start immediately
**Integration:** deferred to #6
**Builds:** `CacheEntry` `stale` and `pendingRefetch` state, `QueryEngine` tag invalidation with Trailing Refetch, `QueryRef.invalidate()`, and `injectGyro()` with `invalidate(...tags)` (`GyroHandle`).

**Demoable outcome:** Invalidating a query through `ref.invalidate()` or invalidating one or more tags through `injectGyro().invalidate(...tags)` refreshes every subscribed matching entry in one deduped pass, marks unsubscribed entries stale with zero background fetches, and collapses in-flight invalidations into at most one Trailing Refetch.

- [x] Calling `injectGyro().invalidate(...tags)` refetches every currently subscribed Cache Entry carrying any of the given tags in one pass.
- [x] A subscribed Cache Entry matched by multiple tags in the same invalidation call refetches only once.
- [x] An unsubscribed Cache Entry matching an invalidated tag is marked stale without starting a background fetch, and refetches automatically on its next subscribe while keeping its prior `data` visible (`isFetching: true`, `isLoading: false`).
- [x] An invalidation arriving while a subscribed Cache Entry already has a fetch in flight does not start a parallel request, and triggers exactly one Trailing Refetch once the in-flight fetch settles.
- [x] Multiple invalidations arriving during one in-flight fetch collapse into a single Trailing Refetch.
- [x] When an entry's last subscriber leaves before its in-flight fetch settles, any queued Trailing Refetch is skipped and the entry stays stale for the next subscribe.
- [x] Calling `ref.invalidate()` on a `QueryRef` refetches its active entry, queues a Trailing Refetch if already fetching, and does nothing when the query is currently `SKIP`ped.
- [x] Tag invalidation and `ref.invalidate()` remain isolated per root injector and never fire network work on the server platform.

## Proof

_Built on:_ 8d8a63ccee83fd671e9b56d892290ddd403dfbab

- Calling `injectGyro().invalidate(...tags)` refetches every currently subscribed Cache Entry carrying any of the given tags in one pass — test: `projects/ng-gyro/src/lib/inject-gyro.spec.ts` › `injectGyro().invalidate > refetches every currently subscribed entry carrying any of the given tags in one pass`, passing
- A subscribed Cache Entry matched by multiple tags in the same invalidation call refetches only once — test: `projects/ng-gyro/src/lib/inject-gyro.spec.ts` › `injectGyro().invalidate > refetches an entry matched by multiple tags in the same call only once`, passing
- An unsubscribed Cache Entry matching an invalidated tag is marked stale without starting a background fetch, and refetches automatically on its next subscribe while keeping its prior `data` visible (`isFetching: true`, `isLoading: false`) — test: `projects/ng-gyro/src/lib/inject-gyro.spec.ts` › `injectGyro().invalidate > marks an unsubscribed entry stale with zero background fetches, then refetches on next subscribe keeping prior data visible`, passing
- An invalidation arriving while a subscribed Cache Entry already has a fetch in flight does not start a parallel request, and triggers exactly one Trailing Refetch once the in-flight fetch settles — test: `projects/ng-gyro/src/lib/inject-gyro.spec.ts` › `injectGyro().invalidate > does not start a parallel request when invalidated in flight, and triggers one Trailing Refetch once the fetch settles`, passing
- Multiple invalidations arriving during one in-flight fetch collapse into a single Trailing Refetch — test: `projects/ng-gyro/src/lib/inject-gyro.spec.ts` › `injectGyro().invalidate > collapses multiple invalidations during one in-flight fetch into a single Trailing Refetch`, passing
- When an entry's last subscriber leaves before its in-flight fetch settles, any queued Trailing Refetch is skipped and the entry stays stale for the next subscribe — test: `projects/ng-gyro/src/lib/inject-gyro.spec.ts` › `injectGyro().invalidate > skips a queued Trailing Refetch when the last subscriber leaves before settlement, keeping the entry stale for the next subscribe`, passing
- Calling `ref.invalidate()` on a `QueryRef` refetches its active entry, queues a Trailing Refetch if already fetching, and does nothing when the query is currently `SKIP`ped — test: `projects/ng-gyro/src/lib/inject-query.spec.ts` › `QueryRef.invalidate > refetches the active entry while keeping prior data visible`, `QueryRef.invalidate > queues a Trailing Refetch when called while already fetching`, `QueryRef.invalidate > does nothing when the query is currently SKIPped`, passing
- Tag invalidation and `ref.invalidate()` remain isolated per root injector and never fire network work on the server platform — test: `projects/ng-gyro/src/lib/inject-gyro.spec.ts` › `injectGyro().invalidate > isolates tag invalidation per root injector`, `injectGyro().invalidate > never fires network work on the server platform`; `projects/ng-gyro/src/lib/inject-query.spec.ts` › `QueryRef.invalidate > isolates ref.invalidate() per root injector`, `on the server platform > never fires network work when ref.invalidate() is called on the server platform`, passing
