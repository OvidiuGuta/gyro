# 06 — Edits and pushes reach paginated lists

**Epic:** 7
**Status:** done
**Label:** ready-for-agent
**Blocked by:** #2, #4
**Integration:** deferred to #8
**Builds:** `update` and `getQueryData` on paginated definitions, the "Updates during a fetch" behaviour, and the demo's mutations, WebSocket channel and temporary-task swap covering the feed and the table (User Stories 39 to 46, 56)

**Demoable outcome:** An edit, a delete or a WebSocket push shows at once in the feed and the table, and a failed save undoes itself in both.

- [x] With "Slow saves" on, editing a task and opening `/feed` or `/table` before the save finishes shows the new title in both.
- [x] Deleting a task on `/feed` removes it at once, and after "Fail next save" it comes back in its place.
- [x] A task created with "Slow saves" on is at the top of `/feed` before the save finishes, is then replaced by the saved one without showing twice, and is in the table after its refetch.
- [x] "WS push" changes the task in the feed and the table with no request.
- [x] One `update` by Typed Tag reaches a plain list and a paginated list of the same item. A paginated query carrying a tag of another shape does not compile.
- [x] `update` by paginated definition receives the flat list and the args.
- [x] An update made while a next page loads, or during a refresh, shows at once and is applied exactly once to the result.
- [x] An optimistic insert or delete changes neither `hasMore`, `lastResult` nor the next page requested.
- [x] `getQueryData` returns the flat list, and `setQueryData` on a paginated query does not compile.
- [x] `pnpm size` passes.

## Proof

_Built on:_ 8b3a5ab4b0165d4f04c4008183402bb266fad16d

- An edit shows in `/feed` and `/table` before the save finishes — test: `projects/demo/src/app/tasks/tasks.api.spec.ts` › `edits the task in its place in both while it is saved, and undoes that when it fails`, `shows the edit in a feed and a table first opened while it is saved`, passing · app: with "Slow saves" on, saved a new title and opened both pages within 300 ms → the new title in both
- A delete on `/feed` is instant, and comes back in its place on failure — test: `projects/demo/src/app/tasks/task-feed/task-feed.spec.ts` › `takes a deleted task away at once, before the server answers, and puts it back in its place when that fails`, passing · app: gone within 150 ms, then back in third place with "Could not delete the task."
- A new task is at the top of the feed, is swapped without showing twice, and is in the table after its refetch — test: `projects/demo/src/app/tasks/task-list/task-list.spec.ts` › `shows the new task at the top of the feed, then the saved one in its place, never both`; `projects/demo/src/app/tasks/tasks.api.spec.ts` › `brings a saved new task to the table with the refetch`, passing · app: "Fresh task" on top at once, exactly one copy in every sample over 2 s, then first in the table
- "WS push" changes the feed and the table with no request — test: `projects/demo/src/app/tasks/tasks.channels.spec.ts` › `replaces a pushed task in its place in the feed and the table with zero extra GET requests, and adds one to neither`, passing · app: the pushed title showed in place in both; the only read was the table's refetch owed to the failed delete before it
- One `update` by Typed Tag reaches a plain and a paginated list, and a tag of another shape does not compile — test: `projects/ng-gyro/src/lib/inject-paginated-query.spec.ts` › `is reached with a plain list by one update by Typed Tag, but not as invalidation only`; `projects/ng-gyro/src/lib/paginated-query.spec.ts` › `takes the tags a query caching the list of items takes, and resolves them from the args`, passing
- `update` by paginated definition receives the flat list and the args — test: `projects/ng-gyro/src/lib/inject-paginated-query.spec.ts` › `runs an update by its definition on the flat list of every args value, and reads each back, with no request`, passing
- An update during a next page or a refresh shows at once and is applied once — test: `projects/ng-gyro/src/lib/inject-paginated-query.spec.ts` › `shows an optimistic change once over the next page when it settles as a success while that loads, then refreshes`, `shows an optimistic change once over the refreshed pages when it settles as a success between two of them, then refreshes again`, and both as a failure, passing
- An optimistic insert or delete changes neither `hasMore`, `lastResult` nor the next page — test: `projects/ng-gyro/src/lib/inject-paginated-query.spec.ts` › `keeps hasMore, lastResult and the next page asked for through an optimistic insert` and `delete`, passing
- `getQueryData` returns the flat list, and `setQueryData` does not compile — test: `projects/ng-gyro/src/lib/inject-paginated-query.spec.ts` › `takes its definition in update and getQueryData, typed as the flat list and the args, and not in setQueryData`, `reads back the flat list, with a pending update only inside an optimistic hook`, passing
- `pnpm size` passes — gate: `ng-gyro` 6.22 kB of 6.25 kB
