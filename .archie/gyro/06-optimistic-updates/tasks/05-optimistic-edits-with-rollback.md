# 05 — Optimistic edits with automatic rollback

**Epic:** 6
**Status:** done
**Label:** ready-for-agent
**Blocked by:** #1, #4
**Integration:** deferred to #8
**Builds:** the engine's list of Pending Updates and the computed data of a cache entry, `defineMutation`'s `optimistic` hook with `update` and `getQueryData`, the "Order of a mutation", "What is refetched on settlement", "Errors in an update function", "The hook is synchronous" and "`reset()`" behaviours, and the demo's update mutation with an `optimistic` hook (User Stories 11 to 25, 33, 34, 45, 46)

**Demoable outcome:** In the demo, a title or status edit shows at once on the detail page, the list and the header, and undoes itself when the save fails.

- [x] With "Slow saves" on, editing a title or status changes the detail page and the header counts immediately, and the list shows it when opened before the save finishes.
- [x] After "Fail next save", the edit shows at once, then every view goes back to the server's data and the detail page shows its error message.
- [x] A successful save never flashes the old value before the refetch lands.
- [x] Every entry the mutation changed is refetched once when it settles, on success and on failure, even when `invalidates` does not cover it. Entries with no subscriber are marked stale with no request.
- [x] Entries the update left unchanged are not refetched unless `invalidates` covers them, and `invalidates` still runs on success only.
- [x] With two saves pending on one entry, both changes show, and either one failing or finishing first leaves the other in place.
- [x] A refetch or a push that lands while a save is pending shows underneath the pending change, and a rollback reveals that newer data.
- [x] A query first opened while a save is pending shows the change, and is refetched when the save settles.
- [x] Inside `optimistic`, `getQueryData` includes pending changes; in channels and on `injectGyro()` it returns server data only.
- [x] An error thrown in `optimistic` shows on the mutation ref, sends no request and changes no cached data.
- [x] Calling the hook's `update` after the hook has returned throws.
- [x] A mutation whose component is destroyed still settles normally, and `reset()` drops every pending change for good.
- [x] A mutation with no `optimistic` hook behaves as before, and `ng-gyro/testing` runs the hook with no API change.
- [x] `pnpm size` passes with the `ng-gyro` limit at 5.5 kB.

## Proof

_Built on:_ 96958f9e0b488e0768d39392dafbd4c88710f486

`O` is `projects/ng-gyro/src/lib/optimistic.spec.ts`.

- An edit changes the detail, header and list at once while the save is pending — test: `projects/demo/src/app/app.spec.ts` › `shows an edit in the detail, the header and the list while the save is pending, whether it is then saved`, passing · app: "Slow saves" on, title and status edits on `/tasks/2` showed within 6 ms; the list opened mid-save showed the new title while `GET /api/tasks/2` still had the old one
- A failed save shows at once, then every view goes back and the error shows — test: `projects/demo/src/app/tasks/task-detail/task-detail.spec.ts` › `shows an edit at once while the save is pending, and undoes it with an error message when it fails`; the `failed` case of the `app.spec.ts` test, passing · app: "Doomed title" → old title and "Could not save changes." in the same frame
- No flash of the old value — test: O › `shows the change on every targeted entry before the handler runs, then never the old value on the way to the refetched data`, `applies the change again to a fetch that started before/during the mutation and lands after its success, then refetches once`, passing · app: every animation frame recorded through a save, old → new only
- Every changed entry is refetched once on success and failure; unsubscribed ones are marked stale — test: O › `on success/failure, refetches each changed entry once and marks one with no subscriber stale with no request`, passing
- Unchanged entries are left alone; `invalidates` runs on success only — test: O › `leaves an entry the update did not change alone, unless invalidates covers it, which runs on success only`, `on success/failure, queues no refetch for an entry the update left unchanged while a refetch of it runs`, passing
- Two pending saves keep their own change — test: O › `keeps each change until its own mutation settles` (all 8 outcome and order combinations), `keeps two calls of one mutation apart, though they run the same update`, passing
- A refetch or push shows underneath, and a rollback reveals it — test: O › `shows a refetch and pushes landing while pending underneath the change, and reveals them on rollback`, passing
- A query first opened while pending shows the change and is refetched — test: O › `shows the change in a query first opened while pending, and on success/failure refetches it once`, passing
- `getQueryData` includes pending changes only inside `optimistic` — test: O › `includes pending changes inside the hook, its own among them, and server data only everywhere else`, passing
- An error in `optimistic` shows on the ref, sends nothing, changes nothing — test: O › `puts an error thrown by the hook/an update function on the ref, sends no request and changes no data, not even with earlier updates`, passing
- A late `update` throws — test: O › `throws when the hook's update is called after the hook returned, changing nothing`, passing
- A destroyed component settles normally; `reset()` drops pending changes for good — test: O › `settles as usual once the component that called it is destroyed`, `drops pending changes for good on injectGyro().reset(), and a later success/failure touches nothing`, passing
- No hook behaves as before; `ng-gyro/testing` runs the hook with no API change — test: `projects/ng-gyro/src/lib/inject-mutation.spec.ts` with its assertions unchanged; `projects/ng-gyro/testing/src/lib/testing-controller.spec.ts` › `runs a mutation's optimistic hook through the real engine, showing its change while the call is pending, then flushed or failed`, passing
- `pnpm size` passes at 5.5 kB — gate: `ng-gyro` 5.49 kB of 5.5 kB
