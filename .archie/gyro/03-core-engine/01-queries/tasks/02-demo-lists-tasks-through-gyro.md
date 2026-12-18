# 02 — Demo lists tasks through Gyro

**Epic:** 3.1
**Status:** done
**Label:** ready-for-agent
**Blocked by:** None — can start immediately
**Integration:** deferred to #9
**Builds:** Data: Cache Entry keyed by definition reference, entry shape with `serverData` / `serverVersion`, the Tag Index, the mocks' in-memory task store. Contract: `defineTag`, `defineQuery(config)` with `{ handler, tags? }` for a zero-arg query, `injectQuery(def)`, `QueryRef`, `QueryStatus`, the exported types, `GET /api/tasks`, the demo's `/` route. Structure: the internal engine service, `injectQuery` as a thin adapter released on `DestroyRef`, the demo's task API module.

**Demoable outcome:** The demo's `/` page lists the tasks through `injectQuery` on a zero-arg query tagged `taskTags.all()`, instead of a raw `resource()`.

- [x] `/` shows a loading state, then the tasks served by the mocks' in-memory store.
- [x] While the first fetch runs, the ref reports `status` `pending`, `isLoading` and `isFetching` true; after it, `success` with both false.
- [x] Two components subscribing to the same query at once cause one request.
- [x] A static and a parameterized tag built with `defineTag` are branded: a plain string is a type error where a `Tag` is expected.
- [x] The query's args and data types are inferred with no generics at the definition or the call site; `injectQuery(tasks.list)` takes no args.
- [x] `injectQuery` works with no `provideGyro` call.
- [x] `ng-gyro` adds no runtime dependency and imports nothing from RxJS; the core entry point stays inside its size budget.

## Proof

_Built on:_ e1074cc

- `/` shows a loading state, then the tasks served by the mocks' in-memory store — test: `projects/demo/src/app/tasks/task-list/task-list.spec.ts` › `shows a loading state, then the titles of the tasks GET /api/tasks serves`, passing · app: opened `/` → the three seed tasks with counters, one `GET /api/tasks` in the network log.
- While the first fetch runs, the ref reports `pending`, `isLoading` and `isFetching` true; after it, `success` with both false — test: `projects/ng-gyro/src/lib/inject-query.spec.ts` › `is pending, loading and fetching during the first fetch, then succeeds`, passing.
- Two components subscribing to the same query at once cause one request — test: `projects/ng-gyro/src/lib/inject-query.spec.ts` › `shares one request between two components subscribing at once`, passing.
- Static and parameterized tags are branded; a plain string is a type error where a `Tag` is expected — test: `projects/ng-gyro/src/lib/tag.spec.ts` › `brands both kinds, so a plain string is not a Tag`, passing under `pnpm typecheck`.
- Args and data are inferred with no generics; `injectQuery(tasks.list)` takes no args — test: `projects/ng-gyro/src/lib/inject-query.spec.ts` › `infers a zero-arg query and its data from the handler, with no generics` and `works with no provider set up, taking no args for a zero-arg query`, passing.
- `injectQuery` works with no `provideGyro` call — test: `projects/ng-gyro/src/lib/inject-query.spec.ts` › `works with no provider set up, taking no args for a zero-arg query`, passing.
- `ng-gyro` adds no runtime dependency, imports nothing from RxJS, and stays inside its size budget — diff: `projects/ng-gyro/eslint.config.js` bans `rxjs` imports (lint green); `dist/ng-gyro/package.json` has Angular peers only; `pnpm size` 971 B of 10 kB. not driven: build facts, nothing on screen.
