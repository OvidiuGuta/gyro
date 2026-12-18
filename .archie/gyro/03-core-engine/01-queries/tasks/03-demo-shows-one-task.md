# 03 — Demo shows one task

**Epic:** 3.1
**Status:** done
**Label:** ready-for-agent
**Blocked by:** #2
**Integration:** deferred to #9
**Builds:** Data: args serialized stably (sorted object keys, `undefined` fields dropped) under the definition reference; JSON-like args only. Contract: parameterized `tags` as `(args) => Tag[]` against `NoInfer` args, `injectQuery(def, () => args | SKIP)` with a signal passed as is, `SKIP`, `GET /api/tasks/:id` with a 404 for an unknown id, the demo's `/tasks/:id` route with the id bound from the route as a signal input. Structure: `injectQuery` moving its subscription between entries when the serialized args change.

**Demoable outcome:** Clicking a task on `/` opens `/tasks/:id` showing that task, and going back shows the list again without fetching it.

- [x] Each task on `/` links to `/tasks/:id`, which shows that task and links back.
- [x] Going list → task → back sends no second `GET /api/tasks`; opening a task already visited sends no second `GET /api/tasks/:id`.
- [x] Changing the id resets `data` to `undefined` with `isLoading` true until the new task arrives, unless that task is already cached, in which case it shows at once.
- [x] Args passed as `SKIP` report `status` `idle` and send no request.
- [x] Args objects with the same values in a different key order share one entry and one request.
- [x] An unknown id gets a 404 from the mocks.
- [x] `injectQuery(tasks.byId, this.id)` type-checks with a signal input, and passing args of the wrong type is a type error.

## Proof

_Built on:_ ade6b2d

- Each task on `/` links to `/tasks/:id`, which shows that task and links back — test: `projects/demo/src/app/tasks/task-list/task-list.spec.ts` › `links each task to its page`; `projects/demo/src/app/app.spec.ts` › `shows the task at /tasks/:id, with the id bound from the route`; `projects/demo/src/app/tasks/task-detail/task-detail.spec.ts` › `shows a loading state, then the task with its id, and links back to the list`, passing · app: clicked "Set up the workspace" → `/tasks/2` showed the task with its status, id, updated and version, and an "All tasks" link back.
- List → task → back sends no second `GET /api/tasks`; reopening a visited task sends no second `GET /api/tasks/:id` — test: `projects/ng-gyro/src/lib/inject-query.spec.ts` › `fetches nothing when a component remounts on a cached entry` and `shows an already cached entry at once when the args change back to it, fetching nothing`, passing · app: `/` → task 2 → back → task 2 → back; the page's resource log held exactly `/api/tasks` and `/api/tasks/2`, once each.
- Changing the id resets `data` with `isLoading` true until the new task arrives, unless cached — test: `projects/ng-gyro/src/lib/inject-query.spec.ts` › `resets to an empty loading entry when the args change, until the new data arrives`, `shows an already cached entry at once when the args change back to it, fetching nothing` and `lands a late result in its own entry, never under the new args`, passing.
- Args passed as `SKIP` report `idle` and send no request — test: `projects/ng-gyro/src/lib/inject-query.spec.ts` › `reports idle and sends no request while the args are SKIP, then fetches once they exist`, passing.
- Args with the same values in a different key order share one entry and one request — test: `projects/ng-gyro/src/lib/inject-query.spec.ts` › `shares one entry and one request between args with the same values in any key order`, passing.
- An unknown id gets a 404 from the mocks — test: `projects/demo/src/app/tasks/tasks.api.spec.ts` › `rejects with the 404 the mocks send for an unknown id`, passing · app: opened `/tasks/99` → the request returned 404 and the page showed "Could not load this task."
- `injectQuery(tasks.byId, this.id)` type-checks with a signal input; wrong args are a type error — test: `projects/ng-gyro/src/lib/inject-query.spec.ts` › `takes a signal input as args and rejects args of the wrong type`, passing under `pnpm typecheck`.
