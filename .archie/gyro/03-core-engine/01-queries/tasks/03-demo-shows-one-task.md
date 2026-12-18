# 03 — Demo shows one task

**Epic:** 3.1
**Status:** todo
**Label:** ready-for-agent
**Blocked by:** #2
**Integration:** deferred to #9
**Builds:** Data: args serialized stably (sorted object keys, `undefined` fields dropped) under the definition reference; JSON-like args only. Contract: parameterized `tags` as `(args) => Tag[]` against `NoInfer` args, `injectQuery(def, () => args | SKIP)` with a signal passed as is, `SKIP`, `GET /api/tasks/:id` with a 404 for an unknown id, the demo's `/tasks/:id` route with the id bound from the route as a signal input. Structure: `injectQuery` moving its subscription between entries when the serialized args change.

**Demoable outcome:** Clicking a task on `/` opens `/tasks/:id` showing that task, and going back shows the list again without fetching it.

- [ ] Each task on `/` links to `/tasks/:id`, which shows that task and links back.
- [ ] Going list → task → back sends no second `GET /api/tasks`; opening a task already visited sends no second `GET /api/tasks/:id`.
- [ ] Changing the id resets `data` to `undefined` with `isLoading` true until the new task arrives, unless that task is already cached, in which case it shows at once.
- [ ] Args passed as `SKIP` report `status` `idle` and send no request.
- [ ] Args objects with the same values in a different key order share one entry and one request.
- [ ] An unknown id gets a 404 from the mocks.
- [ ] `injectQuery(tasks.byId, this.id)` type-checks with a signal input, and passing args of the wrong type is a type error.
