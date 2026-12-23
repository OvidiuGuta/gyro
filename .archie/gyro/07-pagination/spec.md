# Spec: Pagination

**Epic:** 7

## Problem Statement

REST APIs return long lists in pages, and Gyro has no way to load them into one growing list. A developer building infinite scroll or a "Load more" button has to call an action for each page, join the results by hand, and work out when the list ends. That hand-made list sits outside the cache, so it misses invalidation, polling, realtime pushes and optimistic updates. Keeping it correct is hard: with skip/take, one insert or delete shifts every later page and causes duplicate or missing rows.

Numbered pages already work by passing the page number as a query arg, but the table goes blank each time the user moves to a page that is not cached.

## Solution

**Growing lists.** `definePaginatedQuery` declares how to load one page, where the items sit in it, and what the next Page is, or that the list has ended. The Page can be skip/take, a page number, a cursor or anything else, under any name, and its type is inferred. A component reads the result as one flat, typed list and calls `loadMore()`. Everything Gyro does for a normal query works on it too: invalidation, polling, channels, optimistic updates and warm caching.

**Numbered pages.** An opt-in on `injectQuery` keeps the previous data on screen while new args load. It works for any args change, so it covers search boxes and filters as well.

The demo shows both, with an infinite scroll page and a numbered table page on the same tasks as every other view.

## User Stories

### Defining a paginated query

1. As an application developer, I want to declare a paginated query once at module level, so that it is used and shared like any other definition.
2. As an application developer, I want the Page to be any type I choose, such as `{ skip, take }`, a page number or a cursor plus a size, so that it matches my API's own names.
3. As an application developer, I want the definition to state the first Page, so that the first page needs no special case.
4. As an application developer, I want the next Page worked out from the last Page Result and the Page that fetched it, so that skip/take, page numbers and cursors are each a one-line function.
5. As an application developer, I want to end the list by returning no next Page, so that I can use a short page, `hasMore`, a null cursor or a total as my rule.
6. As an application developer, I want pagination to work when my API returns no total, so that I am not forced to change the backend.
7. As an application developer, I want to say where the items sit in a response, so that both a bare array and a wrapped `{ items, total }` work.
8. As an application developer, I want args, items, Page and Page Result types inferred, so that I write no generics at the call site.
9. As an application developer, I want paginated queries to take args such as a status filter, so that each filter has its own cached list.
10. As an application developer, I want to use a Setup Factory, so that I can inject `HttpClient` as I do for other definitions.
11. As an application developer, I want handlers to return a `Promise` or a `Subscribable`, so that paginated queries accept the same handlers as normal ones.
12. As an application developer, I want an optional schema to validate each page, so that bad data becomes an error and never reaches the cache.
13. As an application developer, I want to declare tags and a default poll interval, so that freshness is set up the same way as on a normal query.
14. As an application developer, I want to optionally say what identifies an item, so that Gyro drops an item it has already loaded.

### Reading and loading more

15. As an application developer, I want `data` to be one flat list of items, so that my template is a single loop.
16. As an application developer, I want `loadMore()` on the ref, so that a button, a scroll trigger or virtual scroll can all load the next page.
17. As an application developer, I want a signal that says whether there are more pages, so that I can hide the button or stop the trigger.
18. As an application developer, I want a signal that says the next page is loading, so that I can show a spinner at the bottom and not over the whole list.
19. As an application developer, I want `loadMore()` to do nothing while a next page is already loading or when the list has ended, so that a scroll trigger can call it freely.
20. As an application developer, I want the last Page Result as the server sent it, fully typed, so that I can show an optional total.
21. As an end user, I want the pages I already loaded to stay in place while the next one loads, so that my scroll position holds.
22. As an end user, I want every page I loaded to be there when I come back to a list, so that I continue where I left off.
23. As an application developer, I want two components reading the same paginated query and args to share one list and its requests, so that they never disagree.
24. As an application developer, I want `SKIP` and changing args to work as they do on a normal query, so that there is nothing new to learn.

### Failures

25. As an end user, I want the loaded items to stay on screen when the next page fails, so that one bad request doesn't cost me the list.
26. As an application developer, I want a failed next page reported in its own error signal, with `status` and `error` unchanged, so that I can show a retry at the bottom.
27. As an end user, I want loading more again to retry the failed page, so that I can carry on.
28. As an application developer, I want a failed first load or refresh reported in the normal `error` and `status`, so that it is handled like any other query.
29. As an end user, I want the old list to stay complete when a refresh fails partway, so that I never see half-refreshed data.

### Staying fresh

30. As an application developer, I want an invalidation to refetch every loaded page in order from the first, so that shifted pages give no duplicates and no gaps.
31. As an end user, I want the old list to stay until the whole refresh is done and then change at once, so that rows don't jump about.
32. As an end user, I want a refresh to end early when the list has become shorter, so that deleted rows don't linger and no needless requests are sent.
33. As an application developer, I want a poll to refresh all loaded pages on the same terms, so that polling needs no special case.
34. As an application developer, I want a paginated list nobody is showing to be marked stale and not refetched, so that off-screen lists cost no requests.
35. As an end user, I want a stale list to show at once when I return and then refresh behind the scenes, so that I see no loading state.
36. As an application developer, I want an invalidation that arrives while a page is loading, and a `loadMore()` that arrives during a refresh, to both take effect, so that no update and no user action is lost.
37. As an application developer, I want paginated lists to count toward the idle limit and to be cleared by `reset()`, so that memory and logout work as they do today.
38. As an application developer, I want paginated queries to fetch nothing on the server, so that they are as SSR-safe as normal ones.

### Changing cached data

39. As an application developer, I want `update` by paginated query definition to give me the flat list and the args, so that I write the same function as for a normal list.
40. As an application developer, I want a paginated query to carry the same Typed Tag as a plain list of that item, so that one `update` reaches both.
41. As an end user, I want my optimistic create, edit or delete to show in a paginated list at once and roll back on failure, so that it behaves like every other view.
42. As an application developer, I want a realtime push to change a paginated list through `update` with no request, so that deep lists stay cheap to keep fresh.
43. As an application developer, I want cached changes to leave the next Page unaffected, so that an optimistic insert or delete never skews the next request.
44. As an application developer, I want an `update` made while a next page or a refresh is running to be kept, so that neither the change nor the fetched data is lost.
45. As an application developer, I want `getQueryData` to return the flat list of a paginated query, so that reads work the same way everywhere.
46. As an application developer, I want the compiler to reject `setQueryData` on a paginated query, so that I can't create a list Gyro is unable to continue.

### Numbered pages

47. As an application developer, I want an opt-in on `injectQuery` that keeps the previous data while new args load, so that a table doesn't go blank between pages.
48. As an application developer, I want `status` to be `pending` while the previous data is shown, so that I can dim old rows without dimming on background refreshes.
49. As an application developer, I want a page that is already cached to show at once, so that going back is instant.
50. As an application developer, I want the option to work for any args change, so that search and filters benefit too.
51. As an application developer, I want queries without the option to behave exactly as today, so that a detail page never shows the previous record by accident.

### Testing, demo and docs

52. As an application developer, I want `ng-gyro/testing` to answer or fail each page separately, so that I can test loading more, the end of the list and a failed page.
53. As an application developer, I want to run a paginated definition on its own in a test, so that I can check its handler, next Page and tags directly.
54. As a demo visitor, I want an infinite scroll page over many tasks that loads more as I scroll, so that I can see the feature working.
55. As a demo visitor, I want a table with numbered pages that keeps its rows while the next page loads, so that I can see the option working.
56. As a demo visitor, I want an edit, a create, a delete and a WebSocket push to reach both new pages, so that I can see every view agree.
57. As a demo visitor, I want to see a failed next page and retry it, so that I can see the list survive.
58. As a library author, I want the mock API to serve tasks by skip/take, with enough tasks to scroll through, so that the demo and tests use a realistic backend.
59. As a library author, I want the existing demo pages to keep working unchanged, so that Epic 6's proof still stands.
60. As an application developer, I want the skip/take recipe with the short-page rule and an `IntersectionObserver` example to copy, so that the common case takes minutes.
61. As a library author, I want `ng-gyro` to stay within its size budget, with any raise justified, so that every byte earns its place.

## Implementation Decisions

### Data

Nothing persists; everything lives in memory in the engine and its cache entries.

- **A paginated list is a normal cache entry** whose `serverData` is the flat item list. Pending Updates, confirmed updates, tags, the idle limit, eviction, polling and `reset()` apply to it as they are.
- **The entry also keeps its paging state:** how many pages are loaded, the next Page (or that the list has ended), the last Page Result, whether a next page is loading or waiting to load, and its error. All of it comes from server results only, so a Cache Update never changes it.
- The mock task store gains two settings, slow pages on/off and fail next page, which reset with the store.

### Contract

New exports of `ng-gyro`: `definePaginatedQuery`, `injectPaginatedQuery`, and the types `PaginatedQueryDefinition` and `PaginatedQueryRef`.

`definePaginatedQuery` takes a config, or a Setup Factory returning one:

```ts
{
  firstPage: { skip: 0, take: 20 },
  handler: (status: Status | undefined, { page, signal }) => http.get<TaskPage>(...),
  items: (result) => result.items,
  nextPage: (result, { skip, take }) =>
    result.items.length < take ? undefined : { skip: skip + take, take },
  itemId: (task) => task.id, // optional
  tags, schema, pollIntervalMs, // optional, as on defineQuery
}
```

- The Page type is inferred from `firstPage`, the args and Page Result from `handler` (or from `schema`'s output), and the item from `items`. A trial of these types compiled under the repo's TypeScript for skip/take, page numbers, cursors, bare arrays and a schema. A cursor API with no first cursor writes `firstPage: undefined as string | undefined`.
- `nextPage` ends the list by returning `undefined` or `null`.
- `tags` accepts the same tags as a normal query caching `TItem[]`.

`injectPaginatedQuery(def, args?, options?)` takes args, `SKIP` and options as `injectQuery` does. Its ref has every member of `QueryRef<TItem[]>`, plus:

- `hasMore`: false until the first page has loaded, and once the list has ended.
- `isLoadingMore`: true from the `loadMore()` call until that page settles, including while it waits for a refresh.
- `loadMoreError`: the last next-page failure. Cleared by the next `loadMore()` and by a successful refresh.
- `lastResult`: the last Page Result, or `undefined`.
- `loadMore()`: returns nothing. It does nothing while a next page is loading or waiting, when the list has ended, before the first page has loaded, on `SKIP`, on the server, and on a destroyed ref or one detached by `reset()`.

Changes to existing exports:

- `QueryOptions` gains `keepPreviousData?: boolean`, for both inject functions.
- `update` and `getQueryData` accept a paginated definition everywhere they are offered. `setQueryData` does not.

Behaviour every Task relies on:

- **One request at a time per list.** Loading more and refreshing never overlap.
- **A refresh** covers the first load, an invalidation, a poll and a return to a stale list. It loads as many pages as were loaded when it started, at least one, in order from `firstPage`, each next Page worked out from the new result. It ends early when the list has ended. Items, last Page Result and `hasMore` change together, once, when it is done. If any page fails, nothing changes except `error` and `status`.
- **Loading more** appends one page. It leaves `status`, `error`, staleness and the poll countdown alone, whether it succeeds or fails. A poll that comes due meanwhile runs right after it.
- **`isFetching`** is true during both. **`isLoading`** is true only in a first load.
- **Overlaps.** `loadMore()` during a refresh waits for it, then runs if there is still more, even if the refresh failed. An invalidation during either one queues a Trailing Refetch. When both are waiting, the next page loads first and the Trailing Refetch then covers it, so a stream of invalidations can't hold up scrolling.
- **Nobody watching.** A running request carries on when the last subscriber leaves, as today, but a waiting `loadMore()` is dropped. A refresh stops between pages once its entry is evicted or reset.
- **Updates during a fetch.** A next page is appended to the server list as it was when that load started, and the confirmed updates made since are then applied once to the whole, the same way as for any fetch.
- **`itemId`** drops an item whose id is already in the list, keeping the first. It works on server results only, before any update is applied.
- **An error thrown by `items`, `nextPage` or `itemId`** counts as that load's failure.
- **`keepPreviousData`.** While new args load for the first time, `data` (and `lastResult`) stay those of the last args that had data, read from their entry, so Cache Updates still show in them. `status` is `pending`, `isFetching` is true, `isLoading` is false and `hasMore` is false. If the new args fail, `data` is `undefined` and `status` is `error`. `SKIP` and `reset()` drop the previous data. Args that are already cached show at once.

`ng-gyro/testing`:

- `expectOne`, `match`, `expectNone`, `stub`, `stubError` and `clearStub` accept a paginated definition. They match on args as today. The call also has `page`, `flush` takes a Page Result, and a stub's function receives `page` beside `signal`. The definition's own `items` and `nextPage` run on what is flushed.
- `testDefinition` on a paginated definition returns `run(args, { page, signal })`, where `page` defaults to `firstPage`, plus `items`, `nextPage` and `tags`.

`@gyro/mocks` adds, all Node-safe:

- `GET /api/tasks?skip=&take=`, with an optional `status`, returning `{ items, total }`, newest first. Without `skip` and `take` the endpoint answers as it does today.
- `POST /api/sim/add-tasks` with `{ count }`, `POST /api/sim/slow-pages` with `{ enabled }`, and `POST /api/sim/fail-next-page`. The last two affect only skip/take reads.

### Structure

- **No second engine.** The existing engine runs both kinds of fetch through its one settlement path, and the cache entry owns the paging state and its data rules, as it owns those for updates today.
- The paginated definition and its inject function are modules of their own, beside the ones for queries. The two inject functions share the code that follows args and holds the subscription.
- The testing interceptor seam passes the Page along with the signal.
- In the demo:
  - The header gets links to the task list and two new pages, `/feed` and `/table`.
  - `/feed` is the infinite list: existing task rows with their delete button, an `IntersectionObserver` trigger, "40 of 103" from the total, and a "Could not load more" message with a Retry button. After a failed page the trigger waits for Retry.
  - `/table?page=2` is a table with numbered pages and `keepPreviousData`, which dims its rows while `status()` is `pending`.
  - The feed query carries the Typed Tag for all tasks. The table query caches `{ items, total }`, so it carries that tag as invalidation only.
  - Edits and WebSocket pushes replace a task in place in both. A delete removes it from both. A create goes to the top of the feed at once and reaches the table with the refetch. The swap of a temporary task for the saved one covers the feed too.
  - The simulation toolbar gets a "Pages" group: "Add 100 tasks", "Slow pages" and "Fail next page". "Add 100 tasks" is a mutation, so its tags refresh every view.
- The package README gets the skip/take recipe with the short-page rule, the cursor variant and the `IntersectionObserver` example.

### Dependencies

None added. The `ng-gyro` size limit goes from 5.5 kB to 6.25 kB (5.49 kB used today). That is an estimate: the closing Task lowers it to just above the real size, and a Task that would pass it stops and says why. `ng-gyro/testing` stays at 10 kB (5.27 kB used).

## Testing Decisions

Two existing seams, no new one.

- **Seam 1: the public APIs of `ng-gyro` and `ng-gyro/testing`, in Vitest.** Host components read and load more through the public entry points, with hand-settled requests so every overlap is exact. It proves:
  - Types: inferred args, item, Page and Page Result for skip/take, page numbers, cursors, bare arrays and a schema; a wrong `nextPage` return, a mismatched Typed Tag and `setQueryData` on a paginated query all rejected.
  - Loading: the first page, more pages, every way to end a list, the empty last page, repeated `loadMore()` calls, `SKIP`, changing args, two components sharing one list, returning to a warm list, eviction, `reset()` and the server platform.
  - Refreshing: order and count of requests, one visible change at the end, a list that shrank or grew, a failure partway, polling, and a stale list nobody shows.
  - Failures: a failed next page and its retry, a failed first load, and definition functions that throw.
  - Races: load more during a refresh, an invalidation during a load, both waiting, a poll due during a load, and an evicted or reset list mid-refresh.
  - Updates: by definition and by Typed Tag, optimistic change and rollback, an update during a next page and during a refresh applied exactly once, `hasMore` and the next Page unaffected, and duplicates dropped.
  - `keepPreviousData`: a page change, quick changes in a row, a cached page, a failed page, `SKIP`, `reset()`, and unchanged behaviour without the option.
  - The harness: `page` on a call, flushing and failing single pages, stubs, and `testDefinition`.
- **Seam 2: Playwright against the demo.** It proves scrolling loads more until the end, a failed page keeps the list and Retry loads it, a table page keeps its rows while the next one loads, and an edit, a delete and a WebSocket push reach both new pages.

The cache entry's paging rules also get plain unit tests, written with the Task that builds them. The engine is still never tested directly. `pnpm size` checks both budgets.

**Prior art:** the public API specs for queries, polling and optimistic updates, with their deferred and queued-query helpers; the cache entry's unit tests; the harness specs in `ng-gyro/testing`; the demo's optimistic and realtime e2e specs, which count requests and assert on the page. The pagination scenarios on branch `proto/sync-model-spike` are a source of cases, apart from those on per-subscriber depth.

## Out of Scope

- Loading pages backwards from the middle of a list.
- Prefetching pages.
- A limit on how many pages a refresh refetches. It can be added later without breaking anything.
- A scroll directive or any other DOM helper in the library.
- Built-in helpers for one paging style, such as a skip/take shortcut.
- A separate loaded depth per component (ADR-0011).
- A separate signal that marks previous data as old.
- `setQueryData` on paginated queries.
- Automatic retry of a failed page.
- Moving the demo's existing task list to pagination.

## Further Notes

- With the short-page rule, a list whose length is an exact multiple of `take` needs one extra request, which returns an empty page and ends the list.
- An edit to a list with N pages loaded costs N sequential requests once it settles, because entries a mutation patched are always refetched (ADR-0010). A channel push through `update` costs none.
- With skip/take, dropping duplicates covers rows pushed down by an insert elsewhere. A row pulled up by a delete elsewhere can be missed until the next refresh, which fixes it.
- A total read from the last Page Result changes only when that page is refetched, so it can briefly disagree with an optimistic create or delete.
- The spike on branch `proto/sync-model-spike` has a paginated query with race scenarios worth reusing. It tracked depth per subscriber and assumed a cursor; this Epic does neither.
