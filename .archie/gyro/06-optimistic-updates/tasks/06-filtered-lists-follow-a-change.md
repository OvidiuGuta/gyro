# 06 — Filtered lists that follow a change

**Epic:** 6
**Status:** todo
**Label:** ready-for-agent
**Blocked by:** #5
**Integration:** deferred to #8
**Builds:** the `status` filter on `GET /api/tasks`, the demo's task list query with an optional `status`, the All / Open / Done tabs kept in the URL, the shared helper that puts a task into a filtered list in the server's order, and the WebSocket channel updating every list (User Stories 37, 40)

**Demoable outcome:** Marking a task done moves it from the Open tab to the Done tab at once, and a WebSocket push reaches every tab with no extra GET.

- [ ] The list page has All, Open and Done tabs. The chosen tab is in the URL, survives a page reload, and works with the browser's back button.
- [ ] With every tab already visited and "Slow saves" on, marking a task done removes it from Open and adds it to Done before the save finishes, in the same position the server later returns.
- [ ] After a failed save, the task is back in its original tab and gone from the other.
- [ ] The header counts always cover all tasks, whichever tab is open.
- [ ] With every tab already visited, "WS push" updates the task in every tab it belongs to, and removes it from the tab it left, with zero extra GETs.
