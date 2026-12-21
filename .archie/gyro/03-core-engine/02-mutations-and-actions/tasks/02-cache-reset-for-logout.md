# 02 — Cache reset for logout

**Epic:** 3.2
**Status:** todo
**Label:** ready-for-agent
**Blocked by:** #1
**Integration:** deferred to #6
**Builds:** `QueryEngine` monotonic `epoch` and `reset()`, `injectGyro().reset()`, and `QueryRef` detachment into `idle` with clean recovery.

**Demoable outcome:** Calling `injectGyro().reset()` drops all cached entries, aborts every in-flight query fetch, resets mounted `QueryRef`s to `idle` with no automatic refetches, and lets later mounts, args changes, or `ref.invalidate()` fetch fresh data into the new cache.

- [ ] Calling `injectGyro().reset()` drops all cached entries and clears the Tag Index for that root injector without affecting any other root injector.
- [ ] Every in-flight query fetch's `AbortSignal` is aborted when `reset()` runs, and late settlements from aborted fetches never repopulate the cache.
- [ ] Currently mounted `QueryRef`s reset to `status: 'idle'` with `data: undefined`, `error: undefined`, `isLoading: false` and `isFetching: false`, and do not automatically refetch.
- [ ] After `reset()`, a newly mounted query, a mounted query whose args change, or a mounted query on which `ref.invalidate()` is called attaches to a fresh Cache Entry and fetches normally.
- [ ] `reset()` bumps the engine's monotonic epoch so in-flight writes started before `reset()` can be distinguished from post-reset work.
- [ ] `reset()` is safe to call on the server platform and when the cache is already empty.
