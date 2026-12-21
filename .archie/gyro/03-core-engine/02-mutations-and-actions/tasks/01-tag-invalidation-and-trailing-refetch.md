# 01 — Tag invalidation and Trailing Refetch

**Epic:** 3.2
**Status:** todo
**Label:** ready-for-agent
**Blocked by:** None — can start immediately
**Integration:** deferred to #6
**Builds:** `CacheEntry` `stale` and `pendingRefetch` state, `QueryEngine` tag invalidation with Trailing Refetch, `QueryRef.invalidate()`, and `injectGyro()` with `invalidate(...tags)` (`GyroHandle`).

**Demoable outcome:** Invalidating a query through `ref.invalidate()` or invalidating one or more tags through `injectGyro().invalidate(...tags)` refreshes every subscribed matching entry in one deduped pass, marks unsubscribed entries stale with zero background fetches, and collapses in-flight invalidations into at most one Trailing Refetch.

- [ ] Calling `injectGyro().invalidate(...tags)` refetches every currently subscribed Cache Entry carrying any of the given tags in one pass.
- [ ] A subscribed Cache Entry matched by multiple tags in the same invalidation call refetches only once.
- [ ] An unsubscribed Cache Entry matching an invalidated tag is marked stale without starting a background fetch, and refetches automatically on its next subscribe while keeping its prior `data` visible (`isFetching: true`, `isLoading: false`).
- [ ] An invalidation arriving while a subscribed Cache Entry already has a fetch in flight does not start a parallel request, and triggers exactly one Trailing Refetch once the in-flight fetch settles.
- [ ] Multiple invalidations arriving during one in-flight fetch collapse into a single Trailing Refetch.
- [ ] When an entry's last subscriber leaves before its in-flight fetch settles, any queued Trailing Refetch is skipped and the entry stays stale for the next subscribe.
- [ ] Calling `ref.invalidate()` on a `QueryRef` refetches its active entry, queues a Trailing Refetch if already fetching, and does nothing when the query is currently `SKIP`ped.
- [ ] Tag invalidation and `ref.invalidate()` remain isolated per root injector and never fire network work on the server platform.
