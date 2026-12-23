# 02 — Direct writes stop cancelling fetches

**Epic:** 6
**Status:** done
**Label:** ready-for-agent
**Blocked by:** None — can start immediately
**Integration:** deferred to #8
**Builds:** the cache entry in its own module, owning its data rules; the confirmed updates it keeps since its running fetch started; the "`setQueryData`" and "A landing fetch" behaviours; the deletion of `serverVersion` (User Stories 28, 31)

**Demoable outcome:** Calling `setQueryData` while a fetch is running shows the value at once, lets the fetch finish, and still shows the value after it lands.

- [x] `setQueryData` during a running fetch shows the value immediately, the fetch's abort signal does not fire, and `isFetching` stays true until the fetch settles.
- [x] When that fetch lands, the written value is still what the query shows.
- [x] An invalidation queued during the fetch still causes one Trailing Refetch after a direct write, and that refetch's result is what the query shows.
- [x] A write during a query's first load ends its loading state at once.
- [x] If the running fetch fails after a write, the written value stays and the error is reported as for any failed refetch.
- [x] A fetch started after the write replaces the written value.
- [x] `setQueryData` still creates a missing entry, sets `success`, clears the error and staleness, and restarts the poll countdown.
- [x] The Epic 5.2 tests that asserted an aborted fetch or a cleared Trailing Refetch now assert the new behaviour, and nothing in the library refers to `serverVersion`.

## Proof

_Built on:_ 02670f5204a74b11934e901bc1d21539661e922f

`IG` is `projects/ng-gyro/src/lib/inject-gyro.spec.ts` › `injectGyro().setQueryData`; `CE` is `projects/ng-gyro/src/lib/cache-entry.spec.ts` › `CacheEntry`.

- A write shows at once, the signal does not fire, `isFetching` stays true — test: IG › `shows a write made during a running fetch at once without aborting the fetch, and keeps showing it once the fetch lands`, passing
- The written value still shows when the fetch lands — test: the same IG test; CE › `puts a value written during a fetch on top of its result, null and undefined included`, passing
- One Trailing Refetch still runs and its result shows — test: IG › `keeps a queued Trailing Refetch across a write, running it once and showing its result`, passing
- A write during the first load ends loading at once — test: IG › `ends a query's first load at once when written before its fetch lands`, passing
- A failed fetch keeps the written value and reports the error — test: IG › `keeps the written value and reports the error when the running fetch fails, then lets the next fetch replace it`, passing
- A later fetch replaces the written value — test: IG › `replaces the written value with the result of a fetch started after the write`, passing
- `setQueryData` creates a missing entry, sets `success`, clears error and staleness, restarts the poll countdown — test: IG › `seeds a cold entry with a direct value or non-undefined updater so a subsequent subscriber reads it immediately with zero fetch`, `applies synchronously without re-running query.schema, clears stale and error, and sets status to success`, `restarts an active poll countdown from the write timestamp, or from the settlement of a fetch running at the write, and ignores undefined updater no-ops`, passing
- The Epic 5.2 tests assert the new behaviour — test: the IG tests above; `projects/ng-gyro/src/lib/channel.spec.ts`, `projects/ng-gyro/src/public-api.spec.ts`, `projects/ng-gyro/testing/src/lib/test-channel.spec.ts` and `projects/ng-gyro/testing/src/public-api.spec.ts`, passing · diff: no `serverVersion` left in `projects/` or `dist/ng-gyro` (searched)
