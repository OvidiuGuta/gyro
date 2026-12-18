# 02 — Demo lists tasks through Gyro

**Epic:** 3.1
**Status:** todo
**Label:** ready-for-agent
**Blocked by:** None — can start immediately
**Integration:** deferred to #9
**Builds:** Data: Cache Entry keyed by definition reference, entry shape with `serverData` / `serverVersion`, the Tag Index, the mocks' in-memory task store. Contract: `defineTag`, `defineQuery(config)` with `{ handler, tags? }` for a zero-arg query, `injectQuery(def)`, `QueryRef`, `QueryStatus`, the exported types, `GET /api/tasks`, the demo's `/` route. Structure: the internal engine service, `injectQuery` as a thin adapter released on `DestroyRef`, the demo's task API module.

**Demoable outcome:** The demo's `/` page lists the tasks through `injectQuery` on a zero-arg query tagged `taskTags.all()`, instead of a raw `resource()`.

- [ ] `/` shows a loading state, then the tasks served by the mocks' in-memory store.
- [ ] While the first fetch runs, the ref reports `status` `pending`, `isLoading` and `isFetching` true; after it, `success` with both false.
- [ ] Two components subscribing to the same query at once cause one request.
- [ ] A static and a parameterized tag built with `defineTag` are branded: a plain string is a type error where a `Tag` is expected.
- [ ] The query's args and data types are inferred with no generics at the definition or the call site; `injectQuery(tasks.list)` takes no args.
- [ ] `injectQuery` works with no `provideGyro` call.
- [ ] `ng-gyro` adds no runtime dependency and imports nothing from RxJS; the core entry point stays inside its size budget.
