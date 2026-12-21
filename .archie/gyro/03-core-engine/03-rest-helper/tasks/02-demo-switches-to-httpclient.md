# 02 — Demo switches to Angular HttpClient

**Epic:** 3.3
**Status:** done
**Label:** ready-for-agent
**Blocked by:** #1
**Integration:** deferred to #3
**Builds:** Demo `appConfig` providing `provideHttpClient(withFetch())`, demo task definitions (`list`, `byId`, `update`) injecting Angular `HttpClient` directly with plain `/api/tasks` and `/api/tasks/:id` paths, and removal of `ApiClient`.

**Demoable outcome:** The demo app fetches and updates tasks through Angular `HttpClient` directly inside Gyro's `defineQuery` and `defineMutation` Handlers with `ApiClient` removed, preserving all existing demo behavior (task list, task detail, live header summary, inline edit, and manual refresh).

- [x] The demo provides Angular `HttpClient` with `provideHttpClient(withFetch())` in `appConfig`.
- [x] The demo's `list`, `byId` and `update` task definitions inject `HttpClient` directly inside their Setup Factories using plain `/api/tasks` and `/api/tasks/:id` paths (with `byId` and `update` relying on `TaskSchema` for result typing and `list` using `http.get<Task[]>(...)`).
- [x] The demo's local `ApiClient` is removed with no remaining references.
- [x] The demo builds, lints, typechecks, and serves the task list, task detail, inline task editing, live header summary refresh, and manual refresh identically to before.

## Proof

_Built on:_ 12991d7885078ae307638cc59fed775e277224b1

- The demo provides Angular `HttpClient` with `provideHttpClient(withFetch())` in `appConfig`. — test: `projects/demo/src/app/app.spec.ts` › `appConfig > provides Angular HttpClient configured with fetch`, passing
- The demo's `list`, `byId` and `update` task definitions inject `HttpClient` directly inside their Setup Factories using plain `/api/tasks` and `/api/tasks/:id` paths (with `byId` and `update` relying on `TaskSchema` for result typing and `list` using `http.get<Task[]>(...)`). — test: `projects/demo/src/app/tasks/tasks.api.spec.ts` › `tasks.list > requests GET /api/tasks through Angular HttpClient`, `tasks.byId > requests GET /api/tasks/:id through Angular HttpClient`, `tasks.update > requests PATCH /api/tasks/:id with the patch body through Angular HttpClient`, passing
- The demo's local `ApiClient` is removed with no remaining references. — diff: deleted `projects/demo/src/app/api-client.ts`; `grep -rn "ApiClient\|api-client" projects/ e2e/` returned zero matches · not driven: static file removal
- The demo builds, lints, typechecks, and serves the task list, task detail, inline task editing, live header summary refresh, and manual refresh identically to before. — test: `projects/demo/src/app/app.spec.ts` › `App > updates the persistent header counts and detail view live on save, and shows the updated task back on /`, `projects/demo/src/app/tasks/task-list/task-list.spec.ts`, `projects/demo/src/app/tasks/task-detail/task-detail.spec.ts`, passing (`pnpm lint`, `pnpm typecheck`, `pnpm test`, `ng build demo`, `pnpm size` all green; full browser Playwright e2e verified in `#3`)
