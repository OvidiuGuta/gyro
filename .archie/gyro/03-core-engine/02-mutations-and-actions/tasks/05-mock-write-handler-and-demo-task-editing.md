# 05 — Mock write handler and demo task editing

**Epic:** 3.2
**Status:** todo
**Label:** ready-for-agent
**Blocked by:** #1, #3
**Integration:** deferred to #6
**Builds:** `@gyro/mocks` `PATCH /api/tasks/:id` handler, demo `ApiClient` `patch`, demo `tasks.update` mutation, persistent `App` header summary, and `TaskDetail` inline editor and manual Refresh button.

**Demoable outcome:** In the demo app, editing a task's title or toggling its status on `/tasks/:id` immediately refreshes the persistent header summary and detail view via tag invalidation, refreshes the task list when navigating back to `/`, and clicking Refresh re-fetches the task through `ref.invalidate()`.

- [ ] `@gyro/mocks` handles `PATCH /api/tasks/:id` by updating `title` and/or `status` in the in-memory task store, incrementing `version`, updating `updatedAt`, and returning the updated `Task` (or `404` for an unknown id), with `resetTaskStore()` restoring the seed state.
- [ ] The demo's `App` shell displays a persistent header summary of open and done task counts driven by `injectQuery(tasks.list)`.
- [ ] The demo's `TaskDetail` view (`/tasks/:id`) provides an inline editor to change a task's title and toggle its status using `injectMutation(tasks.update)`, which invalidates `taskTags.all()` and `taskTags.byId(id)`.
- [ ] Saving an edit on `/tasks/:id` updates the persistent header counts and detail view live without navigating, and navigating back to `/` shows the updated task.
- [ ] `TaskDetail` includes a manual Refresh control wired to `task.invalidate()` that triggers a fresh `GET /api/tasks/:id`.
