# 02 — Cache reset for logout

**Epic:** 3.2
**Status:** done
**Label:** ready-for-agent
**Blocked by:** #1
**Integration:** deferred to #6
**Builds:** `QueryEngine` monotonic `epoch` and `reset()`, `injectGyro().reset()`, and `QueryRef` detachment into `idle` with clean recovery.

**Demoable outcome:** Calling `injectGyro().reset()` drops all cached entries, aborts every in-flight query fetch, resets mounted `QueryRef`s to `idle` with no automatic refetches, and lets later mounts, args changes, or `ref.invalidate()` fetch fresh data into the new cache.

- [x] Calling `injectGyro().reset()` drops all cached entries and clears the Tag Index for that root injector without affecting any other root injector.
- [x] Every in-flight query fetch's `AbortSignal` is aborted when `reset()` runs, and late settlements from aborted fetches never repopulate the cache.
- [x] Currently mounted `QueryRef`s reset to `status: 'idle'` with `data: undefined`, `error: undefined`, `isLoading: false` and `isFetching: false`, and do not automatically refetch.
- [x] After `reset()`, a newly mounted query, a mounted query whose args change, or a mounted query on which `ref.invalidate()` is called attaches to a fresh Cache Entry and fetches normally.
- [x] `reset()` bumps the engine's monotonic epoch so in-flight writes started before `reset()` can be distinguished from post-reset work.
- [x] `reset()` is safe to call on the server platform and when the cache is already empty.

## Proof

_Built on:_ 492ec278bb4d3c53d8d72976a61a183e20f6b6d6

- Calling `injectGyro().reset()` drops all cached entries and clears the Tag Index for that root injector without affecting any other root injector — test: `projects/ng-gyro/src/lib/inject-gyro.spec.ts` › `injectGyro().reset > drops all cached entries and clears the Tag Index for that root injector without affecting another root injector`, passing
- Every in-flight query fetch's `AbortSignal` is aborted when `reset()` runs, and late settlements from aborted fetches never repopulate the cache — test: `projects/ng-gyro/src/lib/inject-gyro.spec.ts` › `injectGyro().reset > aborts every in-flight query fetch and ignores late settlements so they never repopulate the cache`, passing
- Currently mounted `QueryRef`s reset to `status: 'idle'` with `data: undefined`, `error: undefined`, `isLoading: false` and `isFetching: false`, and do not automatically refetch — test: `projects/ng-gyro/src/lib/inject-gyro.spec.ts` › `injectGyro().reset > resets mounted QueryRefs to idle with empty state and does not automatically refetch`, passing
- After `reset()`, a newly mounted query, a mounted query whose args change, or a mounted query on which `ref.invalidate()` is called attaches to a fresh Cache Entry and fetches normally — test: `projects/ng-gyro/src/lib/inject-gyro.spec.ts` › `injectGyro().reset > lets a newly mounted query fetch fresh data into the new cache after reset`, `injectGyro().reset > re-attaches a mounted query and fetches fresh data when its args change after reset`, `injectGyro().reset > re-attaches a mounted query and fetches fresh data when ref.invalidate() is called after reset, while keeping SKIP idle`, passing
- `reset()` bumps the engine's monotonic epoch so in-flight writes started before `reset()` can be distinguished from post-reset work — test: `projects/ng-gyro/src/lib/inject-gyro.spec.ts` › `injectGyro().reset > monotonically advances across repeated resets so recovered refs detach again on subsequent resets`, passing (and diff: `projects/ng-gyro/src/lib/query-engine.ts:64-66`, `173` exposes monotonic `epoch` bumped in `reset()`)
- `reset()` is safe to call on the server platform and when the cache is already empty — test: `projects/ng-gyro/src/lib/inject-gyro.spec.ts` › `injectGyro().reset > is safe to call when the cache is already empty`, `injectGyro().reset > is safe to call on the server platform and resets mounted refs to idle without firing network work`, passing
