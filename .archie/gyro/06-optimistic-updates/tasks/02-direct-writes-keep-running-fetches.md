# 02 — Direct writes stop cancelling fetches

**Epic:** 6
**Status:** todo
**Label:** ready-for-agent
**Blocked by:** None — can start immediately
**Integration:** deferred to #8
**Builds:** the cache entry in its own module, owning its data rules; the confirmed updates it keeps since its running fetch started; the "`setQueryData`" and "A landing fetch" behaviours; the deletion of `serverVersion` (User Stories 28, 31)

**Demoable outcome:** Calling `setQueryData` while a fetch is running shows the value at once, lets the fetch finish, and still shows the value after it lands.

- [ ] `setQueryData` during a running fetch shows the value immediately, the fetch's abort signal does not fire, and `isFetching` stays true until the fetch settles.
- [ ] When that fetch lands, the written value is still what the query shows.
- [ ] An invalidation queued during the fetch still causes one Trailing Refetch after a direct write, and that refetch's result is what the query shows.
- [ ] A write during a query's first load ends its loading state at once.
- [ ] If the running fetch fails after a write, the written value stays and the error is reported as for any failed refetch.
- [ ] A fetch started after the write replaces the written value.
- [ ] `setQueryData` still creates a missing entry, sets `success`, clears the error and staleness, and restarts the poll countdown.
- [ ] The Epic 5.2 tests that asserted an aborted fetch or a cleared Trailing Refetch now assert the new behaviour, and nothing in the library refers to `serverVersion`.
