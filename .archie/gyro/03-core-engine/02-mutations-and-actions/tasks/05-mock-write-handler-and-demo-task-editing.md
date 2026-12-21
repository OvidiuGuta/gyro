# 05 — Mock write handler and demo task editing

**Epic:** 3.2
**Status:** done
**Label:** ready-for-agent
**Blocked by:** #1, #3
**Integration:** deferred to #6
**Builds:** `@gyro/mocks` `PATCH /api/tasks/:id` handler, demo `ApiClient` `patch`, demo `tasks.update` mutation, persistent `App` header summary, and `TaskDetail` inline editor and manual Refresh button.

**Demoable outcome:** In the demo app, editing a task's title or toggling its status on `/tasks/:id` immediately refreshes the persistent header summary and detail view via tag invalidation, refreshes the task list when navigating back to `/`, and clicking Refresh re-fetches the task through `ref.invalidate()`.

- [x] `@gyro/mocks` handles `PATCH /api/tasks/:id` by updating `title` and/or `status` in the in-memory task store, incrementing `version`, updating `updatedAt`, and returning the updated `Task` (or `404` for an unknown id), with `resetTaskStore()` restoring the seed state.
- [x] The demo's `App` shell displays a persistent header summary of open and done task counts driven by `injectQuery(tasks.list)`.
- [x] The demo's `TaskDetail` view (`/tasks/:id`) provides an inline editor to change a task's title and toggle its status using `injectMutation(tasks.update)`, which invalidates `taskTags.all()` and `taskTags.byId(id)`.
- [x] Saving an edit on `/tasks/:id` updates the persistent header counts and detail view live without navigating, and navigating back to `/` shows the updated task.
- [x] `TaskDetail` includes a manual Refresh control wired to `task.invalidate()` that triggers a fresh `GET /api/tasks/:id`.

## Proof

_Built on:_ 551ab8b2d793591e2d19ce8b17a244bd19c77f69

- `@gyro/mocks` handles `PATCH /api/tasks/:id` by updating `title` and/or `status` in the in-memory task store, incrementing `version`, updating `updatedAt`, and returning the updated `Task` (or `404` for an unknown id), with `resetTaskStore()` restoring the seed state — test: `projects/demo/src/app/tasks/tasks.api.spec.ts` › `tasks.update > patches title and status, bumps version and updatedAt, persists in the store, and resets on resetTaskStore()`, `tasks.update > rejects with the 404 the mocks send for an unknown id`, passing
- The demo's `App` shell displays a persistent header summary of open and done task counts driven by `injectQuery(tasks.list)` — test: `projects/demo/src/app/app.spec.ts` › `App > displays a persistent header summary of open and done task counts`, passing
- The demo's `TaskDetail` view (`/tasks/:id`) provides an inline editor to change a task's title and toggle its status using `injectMutation(tasks.update)`, which invalidates `taskTags.all()` and `taskTags.byId(id)` — test: `projects/demo/src/app/tasks/tasks.api.spec.ts` › `tasks.update > invalidates both the task list tag and the updated task tag`, `tasks.update > rejects with a SchemaValidationError when PATCH returns an invalid task`; `projects/demo/src/app/tasks/task-detail/task-detail.spec.ts` › `TaskDetail > saves an edited title and refreshes the detail view with the updated task`, `TaskDetail > toggles the task status and refreshes the detail view`, `TaskDetail > shows an error when saving an edit fails`, passing
- Saving an edit on `/tasks/:id` updates the persistent header counts and detail view live without navigating, and navigating back to `/` shows the updated task — test: `projects/demo/src/app/app.spec.ts` › `App > updates the persistent header counts and detail view live on save, and shows the updated task back on /`, passing
- `TaskDetail` includes a manual Refresh control wired to `task.invalidate()` that triggers a fresh `GET /api/tasks/:id` — test: `projects/demo/src/app/tasks/task-detail/task-detail.spec.ts` › `TaskDetail > re-fetches GET /api/tasks/:id when Refresh is clicked`, passing
