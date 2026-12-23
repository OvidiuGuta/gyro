# 03 — Infinite list

**Epic:** 7
**Status:** todo
**Label:** ready-for-agent
**Blocked by:** #1, #2
**Integration:** deferred to #8
**Builds:** `definePaginatedQuery`, `injectPaginatedQuery`, `PaginatedQueryDefinition` and `PaginatedQueryRef` except `loadMoreError`, the paging state on the cache entry, the "Loading more" and "`itemId`" behaviours, the code shared by the two inject functions, and the `/feed` page with its query (User Stories 1 to 24, 37, 38, 54)

**Demoable outcome:** On `/feed`, scrolling loads more tasks until the list ends, and leaving and coming back shows every task loaded so far.

- [ ] After "Add 100 tasks", `/feed` shows the 20 newest and loads 20 more each time the user reaches the bottom, until all are shown. It then stops asking.
- [ ] The feed shows how many are loaded out of the total, such as "40 of 103".
- [ ] Loaded tasks stay in place while the next page loads, with a loading sign at the bottom only.
- [ ] Opening a task and going back shows every task loaded before, with no request.
- [ ] Calling `loadMore()` repeatedly while a page loads, before the first page has loaded, or after the end sends no extra request.
- [ ] A list whose length is an exact multiple of the page size ends after one empty page.
- [ ] Returning `undefined` or `null` from `nextPage` ends the list.
- [ ] A task pushed down into the next page by a newer one is shown once.
- [ ] Args, item, Page and Page Result types are inferred for skip/take, page numbers, cursors, bare arrays and a schema, and a `nextPage` returning the wrong type does not compile.
- [ ] Two components reading the same list share its items and its requests, and each args value has its own list.
- [ ] `SKIP`, changing args, `keepPreviousData`, the idle limit and `reset()` work as on a normal query, and nothing is fetched on the server platform.
- [ ] A Page Result that fails the schema becomes an error and never reaches the list.
- [ ] `pnpm size` passes.
