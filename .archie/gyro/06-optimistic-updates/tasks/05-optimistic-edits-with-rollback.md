# 05 — Optimistic edits with automatic rollback

**Epic:** 6
**Status:** todo
**Label:** ready-for-agent
**Blocked by:** #1, #4
**Integration:** deferred to #8
**Builds:** the engine's list of Pending Updates and the computed data of a cache entry, `defineMutation`'s `optimistic` hook with `update` and `getQueryData`, the "Order of a mutation", "What is refetched on settlement", "Errors in an update function", "The hook is synchronous" and "`reset()`" behaviours, and the demo's update mutation with an `optimistic` hook (User Stories 11 to 25, 33, 34, 45, 46)

**Demoable outcome:** In the demo, a title or status edit shows at once on the detail page, the list and the header, and undoes itself when the save fails.

- [ ] With "Slow saves" on, editing a title or status changes the detail page and the header counts immediately, and the list shows it when opened before the save finishes.
- [ ] After "Fail next save", the edit shows at once, then every view goes back to the server's data and the detail page shows its error message.
- [ ] A successful save never flashes the old value before the refetch lands.
- [ ] Every entry the mutation changed is refetched once when it settles, on success and on failure, even when `invalidates` does not cover it. Entries with no subscriber are marked stale with no request.
- [ ] Entries the update left unchanged are not refetched unless `invalidates` covers them, and `invalidates` still runs on success only.
- [ ] With two saves pending on one entry, both changes show, and either one failing or finishing first leaves the other in place.
- [ ] A refetch or a push that lands while a save is pending shows underneath the pending change, and a rollback reveals that newer data.
- [ ] A query first opened while a save is pending shows the change, and is refetched when the save settles.
- [ ] Inside `optimistic`, `getQueryData` includes pending changes; in channels and on `injectGyro()` it returns server data only.
- [ ] An error thrown in `optimistic` shows on the mutation ref, sends no request and changes no cached data.
- [ ] Calling the hook's `update` after the hook has returned throws.
- [ ] A mutation whose component is destroyed still settles normally, and `reset()` drops every pending change for good.
- [ ] A mutation with no `optimistic` hook behaves as before, and `ng-gyro/testing` runs the hook with no API change.
- [ ] `pnpm size` passes with the `ng-gyro` limit at 5.5 kB.
