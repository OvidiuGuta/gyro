# 03 — Infinite list

**Epic:** 7
**Status:** done
**Label:** ready-for-agent
**Blocked by:** #1, #2
**Integration:** deferred to #8
**Builds:** `definePaginatedQuery`, `injectPaginatedQuery`, `PaginatedQueryDefinition` and `PaginatedQueryRef` except `loadMoreError`, the paging state on the cache entry, the "Loading more" and "`itemId`" behaviours, the code shared by the two inject functions, and the `/feed` page with its query (User Stories 1 to 24, 37, 38, 54)

**Demoable outcome:** On `/feed`, scrolling loads more tasks until the list ends, and leaving and coming back shows every task loaded so far.

- [x] After "Add 100 tasks", `/feed` shows the 20 newest and loads 20 more each time the user reaches the bottom, until all are shown. It then stops asking.
- [x] The feed shows how many are loaded out of the total, such as "40 of 103".
- [x] Loaded tasks stay in place while the next page loads, with a loading sign at the bottom only.
- [x] Opening a task and going back shows every task loaded before, with no request.
- [x] Calling `loadMore()` repeatedly while a page loads, before the first page has loaded, or after the end sends no extra request.
- [x] A list whose length is an exact multiple of the page size ends after one empty page.
- [x] Returning `undefined` or `null` from `nextPage` ends the list.
- [x] A task pushed down into the next page by a newer one is shown once.
- [x] Args, item, Page and Page Result types are inferred for skip/take, page numbers, cursors, bare arrays and a schema, and a `nextPage` returning the wrong type does not compile.
- [x] Two components reading the same list share its items and its requests, and each args value has its own list.
- [x] `SKIP`, changing args, `keepPreviousData`, the idle limit and `reset()` work as on a normal query, and nothing is fetched on the server platform.
- [x] A Page Result that fails the schema becomes an error and never reaches the list.
- [x] `pnpm size` passes.

## Proof

_Built on:_ e0bfd95d9b5f5ecfa9ce221158da740b6d06a542

- `/feed` shows the 20 newest, 20 more at each bottom, then stops — test: `projects/demo/src/app/tasks/task-feed/task-feed.spec.ts` › `shows the 20 newest tasks, 20 more each time the bottom comes into view, and stops at the end`, passing · app: after "Add 100 tasks", scrolling went 20, 40, 60, 80, 100, 103 with one request each, then none
- It shows how many are loaded out of the total — test: the same, which reads "40 of 45", passing · app: "40 of 103" up to "103 of 103"
- Loaded tasks stay in place, loading sign at the bottom only — test: `projects/demo/src/app/tasks/task-feed/task-feed.spec.ts` › `keeps the loaded tasks in place while the next page loads, with a loading sign below them only`, passing · app: with "Slow pages" on, 20 rows and "Loading more…" under them, then 40 rows
- Back from a task shows everything with no request — test: `projects/demo/src/app/tasks/task-feed/task-feed.spec.ts` › `shows every task loaded before on coming back from a task, with no request`, passing · app: opened a task, went back → 103 rows, no `/api/tasks` read
- Repeated `loadMore()`, before the first page or after the end sends nothing extra — test: `projects/ng-gyro/src/lib/inject-paginated-query.spec.ts` › `sends one request for repeated loadMore() calls, and none before the first page or after the end`, passing
- An exact multiple of the page size ends after one empty page — test: `projects/ng-gyro/src/lib/inject-paginated-query.spec.ts` › `ends a list whose length is an exact multiple of the page size after one empty page`, passing
- `undefined` or `null` from `nextPage` ends the list — test: `projects/ng-gyro/src/lib/inject-paginated-query.spec.ts` › `ends the list when nextPage returns undefined` and `null`, passing
- A task pushed down into the next page shows once — test: `projects/ng-gyro/src/lib/inject-paginated-query.spec.ts` › `shows an item that a newer one pushed down into the next page once, when itemId says what it is`, passing
- Types are inferred, and a wrong `nextPage` does not compile — test: `projects/ng-gyro/src/lib/paginated-query.spec.ts` › `infers args, item, Page and Page Result for skip/take`, `infers a page number and a bare array, with no args`, `infers a cursor whose first Page is undefined`, `infers items and the Page Result from the schema's output`, `rejects a nextPage of another type than the first Page, and reading it with injectQuery`, passing
- Two components share a list, and each args value has its own — test: `projects/ng-gyro/src/lib/inject-paginated-query.spec.ts` › `shares one list and its requests between two components`, `keeps a list per args value, and loads nothing on SKIP`, passing
- `SKIP`, changing args, `keepPreviousData`, the idle limit, `reset()` and the server platform — test: `projects/ng-gyro/src/lib/inject-paginated-query.spec.ts` › `keeps a list per args value, and loads nothing on SKIP`, `keeps the previous list and its last result, with no more to load, until the new args load`, `starts over from the first page once the idle limit dropped the list`, `drops the list and a next page on its way on reset(), and loads nothing until re-attached`, `fetches nothing on the server platform`, passing
- A Page Result that fails the schema becomes an error and never reaches the list — test: `projects/ng-gyro/src/lib/inject-paginated-query.spec.ts` › `turns a Page Result that fails the schema into an error and keeps it out of the list`, passing
- `pnpm size` passes — gate: `ng-gyro` 6.08 kB of 6.25 kB
