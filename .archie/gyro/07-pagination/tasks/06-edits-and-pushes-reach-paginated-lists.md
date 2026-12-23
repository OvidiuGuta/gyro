# 06 — Edits and pushes reach paginated lists

**Epic:** 7
**Status:** todo
**Label:** ready-for-agent
**Blocked by:** #2, #4
**Integration:** deferred to #8
**Builds:** `update` and `getQueryData` on paginated definitions, the "Updates during a fetch" behaviour, and the demo's mutations, WebSocket channel and temporary-task swap covering the feed and the table (User Stories 39 to 46, 56)

**Demoable outcome:** An edit, a delete or a WebSocket push shows at once in the feed and the table, and a failed save undoes itself in both.

- [ ] With "Slow saves" on, editing a task and opening `/feed` or `/table` before the save finishes shows the new title in both.
- [ ] Deleting a task on `/feed` removes it at once, and after "Fail next save" it comes back in its place.
- [ ] A task created with "Slow saves" on is at the top of `/feed` before the save finishes, is then replaced by the saved one without showing twice, and is in the table after its refetch.
- [ ] "WS push" changes the task in the feed and the table with no request.
- [ ] One `update` by Typed Tag reaches a plain list and a paginated list of the same item. A paginated query carrying a tag of another shape does not compile.
- [ ] `update` by paginated definition receives the flat list and the args.
- [ ] An update made while a next page loads, or during a refresh, shows at once and is applied exactly once to the result.
- [ ] An optimistic insert or delete changes neither `hasMore`, `lastResult` nor the next page requested.
- [ ] `getQueryData` returns the flat list, and `setQueryData` on a paginated query does not compile.
- [ ] `pnpm size` passes.
