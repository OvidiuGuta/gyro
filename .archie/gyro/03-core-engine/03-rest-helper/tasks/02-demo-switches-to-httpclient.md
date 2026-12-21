# 02 — Demo switches to Angular HttpClient

**Epic:** 3.3
**Status:** todo
**Label:** ready-for-agent
**Blocked by:** #1
**Integration:** deferred to #3
**Builds:** Demo `appConfig` providing `provideHttpClient(withFetch())`, demo task definitions (`list`, `byId`, `update`) injecting Angular `HttpClient` directly with plain `/api/tasks` and `/api/tasks/:id` paths, and removal of `ApiClient`.

**Demoable outcome:** The demo app fetches and updates tasks through Angular `HttpClient` directly inside Gyro's `defineQuery` and `defineMutation` Handlers with `ApiClient` removed, preserving all existing demo behavior (task list, task detail, live header summary, inline edit, and manual refresh).

- [ ] The demo provides Angular `HttpClient` with `provideHttpClient(withFetch())` in `appConfig`.
- [ ] The demo's `list`, `byId` and `update` task definitions inject `HttpClient` directly inside their Setup Factories using plain `/api/tasks` and `/api/tasks/:id` paths (with `byId` and `update` relying on `TaskSchema` for result typing and `list` using `http.get<Task[]>(...)`).
- [ ] The demo's local `ApiClient` is removed with no remaining references.
- [ ] The demo builds, lints, typechecks, and serves the task list, task detail, inline task editing, live header summary refresh, and manual refresh identically to before.
