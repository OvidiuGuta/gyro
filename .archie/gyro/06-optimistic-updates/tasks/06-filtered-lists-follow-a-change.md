# 06 — Filtered lists that follow a change

**Epic:** 6
**Status:** done
**Label:** ready-for-agent
**Blocked by:** #5
**Integration:** deferred to #8
**Builds:** the `status` filter on `GET /api/tasks`, the demo's task list query with an optional `status`, the All / Open / Done tabs kept in the URL, the shared helper that puts a task into a filtered list in the server's order, and the WebSocket channel updating every list (User Stories 37, 40)

**Demoable outcome:** Marking a task done moves it from the Open tab to the Done tab at once, and a WebSocket push reaches every tab with no extra GET.

- [x] The list page has All, Open and Done tabs. The chosen tab is in the URL, survives a page reload, and works with the browser's back button.
- [x] With every tab already visited and "Slow saves" on, marking a task done removes it from Open and adds it to Done before the save finishes, in the same position the server later returns.
- [x] After a failed save, the task is back in its original tab and gone from the other.
- [x] The header counts always cover all tasks, whichever tab is open.
- [x] With every tab already visited, "WS push" updates the task in every tab it belongs to, and removes it from the tab it left, with zero extra GETs.

## Proof

_Built on:_ e43ea6f089870bae5f3809a3e85bf71626b18a0f

Specs are in `projects/demo/src/app/`.

- All, Open and Done tabs, kept in the URL, survive a reload and work with the back button — test: `tasks/task-list/status-tabs/status-tabs.spec.ts` › `links All, Open and Done to their own URL`; `tasks/task-list/task-list.spec.ts` › `shows the tasks and the current tab for $url`; `app.spec.ts` › `status tabs > go back to the tab before with the back button, while the header counts every task`, passing · app: a full page load of `/?status=done` showed the Done tab and its task; All, then back → `?status=open` with Open current
- Marking a task done moves it before the save finishes, in the server's position — test: `app.spec.ts` › `status tabs > move a task marked done from Open to Done while the save is pending, whether it is then saved`; `tasks/place-task.spec.ts`, passing · app: with "Slow saves" on, Open lost "Set up the workspace" and Done showed it second, the same order after the save landed
- After a failed save the task is back in its tab and gone from the other — test: the `failed` case of the same `app.spec.ts` test; `tasks/tasks.api.spec.ts` › `moves the full task between the lists while a status save is pending, and back when it fails`, passing · app: "Fail next save" then "Mark open" → Done lost it, then got it back, and Open did not have it
- The header counts all tasks on any tab — test: asserted in every `status tabs` test of `app.spec.ts`, passing · app: 2 open / 1 done on All, Open and Done alike
- "WS push" updates the task in every tab, removes it from the one it left, zero extra GETs — test: `app.spec.ts` › `status tabs > all follow a WebSocket push with zero extra GETs`; `tasks/tasks.channels.spec.ts` › `moves a pushed task between the cached lists with zero extra GET refetches`, passing · app: the push moved the task from Done to Open and renamed it in All with 0 extra `GET /api/tasks`
