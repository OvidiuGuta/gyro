# Spec: Optimistic updates

**Epic:** 6

## Problem Statement

After a mutation, a Gyro app waits for the server and then for a refetch before the screen changes, so every edit feels slow. Developers who want an instant update have to write the cache by hand, one `(query, args)` pair at a time, and undo it themselves on failure. That is tedious when one record sits in several cached lists, and easy to get wrong when a refetch or a realtime push overlaps the edit.

Channel pushes have the same reach problem, plus one of their own: `setQueryData` cancels any fetch in flight for the entry, so other changes that fetch was carrying are lost.

## Solution

One way to change cached data, the Cache Update `update(queryOrTag, fn)`, used the same way in three places:

- **In a mutation's `optimistic` hook.** The change shows immediately. It is undone automatically if the mutation fails, and every patched entry is refetched once the mutation settles.
- **In a channel's `onEvent`.** A push can reach every affected entry with no refetch.
- **On `injectGyro()`.** App code can change cached data directly.

`update` targets every cached entry of a query definition, or every entry carrying a Typed Tag. It never cancels a fetch: a confirmed update is applied again on top of the fetch's result, so neither is lost. `setQueryData` keeps one job, providing the full value of one exact entry.

The demo shows it with instant edit, create and delete across filtered lists, and controls to slow down or fail the next save.

## User Stories

### Targeting

1. As an application developer, I want `update(queryDefinition, fn)` to run on every cached entry of that query, whatever its args, so that I don't list every filter combination by hand.
2. As an application developer, I want `fn` to receive the entry's current data and its query args, so that I can remove a task from the `open` list and add it to the `done` list in one call.
3. As an application developer, I want `update` by query definition to work on any data shape, including a handler that joins several responses, so that joined views can be updated optimistically.
4. As an application developer, I want a tag to optionally declare the data type it stands for, so that `update(tag, fn)` gives me typed data with no generics or casts at the call site.
5. As an application developer, I want `update(tag, fn)` to run on every cached entry carrying that Typed Tag, across query definitions, so that the common case is one call.
6. As an application developer, I want the compiler to reject a query that carries a Typed Tag but caches a different shape, so that a mistake is a build error and not a wrong screen.
7. As an application developer, I want to mark a Typed Tag as invalidation only on a query, so that a join can still be invalidated by it without being patched by it.
8. As an application developer, I want plain tags to keep working exactly as they do today for invalidation, so that Typed Tags are opt-in.
9. As an application developer, I want the compiler to reject `update` on a plain tag, so that I never receive untyped data.
10. As an application developer, I want entries that `fn` leaves unchanged to count as not patched, so that a broad update doesn't refetch or re-render entries it didn't affect.

### Optimistic mutations

11. As an application developer, I want an optional `optimistic` hook on `defineMutation` that receives the mutation's typed args, `update` and `getQueryData`, so that the optimistic behaviour lives with the mutation and not in each component.
12. As an end user, I want my change to show on every visible view as soon as I make it, so that the app feels instant.
13. As an application developer, I want an optimistic change to roll back automatically when the mutation fails, with the error on the mutation ref as today, so that I write no undo code.
14. As an application developer, I want a rollback to reveal the newest server data, including anything that arrived while the mutation was pending, so that a failure never restores old data.
15. As an end user, I want no flash of the old value between a successful save and the refetch, so that the screen stays steady.
16. As an application developer, I want every entry a mutation patched to be refetched when it succeeds, even if `invalidates` doesn't cover it, so that a guess is always replaced by server data.
17. As an application developer, I want every patched entry to be refetched when the mutation fails too, so that a timeout or a conflict still ends on what the server really holds.
18. As an application developer, I want `invalidates` to keep running on success only, so that existing mutations behave as they do today.
19. As an application developer, I want patched entries with no subscriber to be marked stale and not refetched, so that off-screen data costs no request.
20. As an application developer, I want overlapping mutations on the same entry to each keep their own change, so that one failing or finishing early doesn't undo another.
21. As an application developer, I want a refetch or a push that lands while a mutation is pending to update the data underneath the optimistic change, so that both show.
22. As an application developer, I want an optimistic mutation to finish, roll back or refetch as normal when its component is destroyed, so that navigating away never leaves a guess in the cache.
23. As an application developer, I want `injectGyro().reset()` to discard every pending optimistic change, so that nothing from one session reaches the next.
24. As an application developer, I want an error thrown inside `optimistic` to leave no partial change behind and to surface on the mutation ref, so that a bug in the hook can't corrupt the cache.
25. As an application developer, I want a mutation without an `optimistic` hook to behave exactly as it does today, so that adopting this is gradual.

### Cache updates and direct writes

26. As an application developer, I want the same `update` in a channel's `onEvent`, so that one push reaches every list holding the record with no refetch.
27. As an application developer, I want the same `update` on `injectGyro()`, so that app code can change cached data without a mutation.
28. As an application developer, I want a confirmed update or a direct write to leave a fetch in flight running and to be applied on top of its result, so that neither the push nor the fetch's other changes are lost.
29. As an application developer, I want an update that arrives during a query's first load to be applied when the data lands, so that it isn't lost and `fn` never receives `undefined`.
30. As an application developer, I want `update` to skip queries that aren't cached, so that it never creates an entry from a guess.
31. As an application developer, I want `setQueryData(query, args, value)` to set or create one exact entry, so that I can open a newly created task's page with no loading state.
32. As an application developer, I want the updater form of `setQueryData` removed, so that there is one way to change cached data.
44. As an application developer, I want a typed `getQueryData(query, args)` in the `optimistic` hook, in a channel's `onEvent` and on `injectGyro()`, so that I can build a full record when the args or the event carry only part of it.
45. As an application developer, I want `getQueryData` to include pending changes only inside `optimistic`, so that a channel can never save a guess as confirmed data.
46. As an end user, I want a view I open while a save is pending to show my change too, so that every view agrees.

### Testing and demo

33. As an application developer, I want the component harness to run my `optimistic` hook through the real engine, so that I can check the optimistic data while a call is pending, then flush or fail it, with no new testing API.
34. As a demo visitor, I want title and status edits to show instantly on the detail page, the lists and the header summary, so that I can see one change reach every view.
35. As a demo visitor, I want to create a task and see it in the list at once, so that I can see an optimistic insert replaced by the server's record.
36. As a demo visitor, I want to delete a task and see it disappear at once, so that I can see an optimistic removal.
37. As a demo visitor, I want to filter the list by status, and see a task leave one filter and join the other when its status changes, so that I can see one update reach several cached lists.
38. As a demo visitor, I want a control that slows down saves, so that I can see the optimistic state before the server answers.
39. As a demo visitor, I want a control that fails the next save, so that I can watch the rollback and see the error.
40. As a library author, I want the demo's WebSocket channel to use `update`, so that a push visibly reaches every filtered list with zero extra GETs.
41. As a library author, I want Playwright to prove instant edit, create, delete, filter moves and rollback in a real browser, so that the feature is proven end to end.
42. As a library author, I want joins and race conditions proven by deterministic Vitest tests, so that timing bugs are caught reliably.
43. As a library author, I want `ng-gyro` to stay within its size budget, with any raise justified, so that every byte earns its place.

## Implementation Decisions

### Data

Nothing persists; everything lives in memory in the engine and its cache entries.

- **Pending Updates** live in one ordered, reactive list in the engine, grouped by the mutation call that made them. Each holds its target and its function.
- **A cache entry** keeps its args, its `serverData`, and the confirmed updates made since its running fetch started. The data a query shows is computed: the Pending Updates that target the entry, folded in order over `serverData`. With no `serverData` yet, it stays `undefined`.
- `serverVersion` is deleted; nothing reads it.
- The mock task store gains two save settings, slow on/off and fail next, which reset with the store.

### Contract

Exports of `ng-gyro`:

- `defineTag<TData>(name)` and `defineTag<TData, TArgs>(factory)` return a Typed Tag. The existing calls without type arguments still return a plain tag. `Tag` stays the type of any tag, `TypedTag<TData>` is new, and `invalidates`, `invalidate` and `reconnectTags` accept both.
- `invalidationOnly(tag)` marks a Typed Tag on a query of another shape. It is needed only there.
- `defineQuery`'s `tags` accepts plain tags, Typed Tags whose data type is exactly the query's (an extra optional field inside a `Map`'s or `Set`'s values is not caught), and invalidation-only tags. Existing inference, including a schema's output type, is unchanged.
- One shared cache interface, extended by `GyroHandle` and `ChannelEventContext`:
  - `update(query, (data, args) => data)` and `update(typedTag, (data) => data)`
  - `getQueryData(query, args)`, or `getQueryData(query)` for a zero-arg query, returning the data or `undefined`
  - `setQueryData(query, args, value)`, or `setQueryData(query, value)` for a zero-arg query
- `defineMutation` accepts `optimistic?: (args, ctx) => void`, where `ctx` has `update` and `getQueryData` only.
- `QueryDataUpdater` is removed.

Behaviour every Task relies on:

- **Unchanged:** the same reference, or an array of the same length whose items are all the same references. An unchanged result keeps the old reference, so nothing re-renders.
- **Order of a mutation:** the `optimistic` hook runs synchronously inside `mutate`, before the handler. On success its updates are applied to `serverData`; on failure they are dropped. Either way they leave the pending list, and the refetches start, in one synchronous step before the mutation ref settles.
- **What is refetched on settlement:** on success and on failure, every entry the updates changed, every targeted entry created while the mutation was pending, and every targeted entry still in its first load. On success, the `invalidates` tags as well. Each entry is invalidated once, through the existing invalidation path, so Trailing Refetch and stale marking work as today.
- **`update` changes data only.** It does not touch status, error, staleness, the poll countdown or the idle order. An entry with no data and no running fetch is skipped.
- **`setQueryData`** still sets `success`, clears the error and staleness, and restarts the poll countdown. It no longer aborts the running fetch or clears a queued Trailing Refetch.
- **A landing fetch** has the confirmed updates and direct writes made since it started applied to its result, in order, and then forgets them. If the fetch fails, it forgets them too; data already in `serverData` keeps them.
- **`getQueryData`** never creates an entry, starts a fetch or affects the idle order.
- **Errors in an update function:** `update` runs the function on every target before writing anything, so a throw leaves no change behind. Thrown inside `optimistic`, it fails the mutation, with no request sent. If a function throws later, when it runs again on new data, that run is skipped and the error goes to Angular's `ErrorHandler`.
- **The hook is synchronous.** Calling its `ctx.update` after it returned throws. A disconnected channel's `update` does nothing, as its `invalidate` does today.
- **`reset()`** empties the pending list, and a mutation that settles afterwards touches nothing.

`@gyro/mocks` adds, all Node-safe:

- `GET /api/tasks?status=open|done`, `POST /api/tasks` with `{ title }`, and `DELETE /api/tasks/:id`
- `POST /api/sim/slow-saves` with `{ enabled }`, and `POST /api/sim/fail-next-save`, which makes the next create, edit or delete answer 500 without changing the store

### Structure

- The cache entry moves out of the engine into its own module and owns its data rules: the computed data, applying a confirmed update, and re-applying it when a fetch lands.
- The engine keeps the pending list, finding targets, and invalidation.
- The shared cache interface replaces the `setQueryData` overloads duplicated between channels and `injectGyro()`.
- `ng-gyro/testing` does not change; its interceptor already runs mutations through the real engine.
- In the demo:
  - The task list query takes an optional `status`. The header reads the unfiltered list.
  - Create and delete mutations join the existing update mutation, all three with an `optimistic` hook. They share one pure helper that puts a task into a filtered list in the server's order.
  - The WebSocket channel uses `update` for the detail and every list.
  - The list page gets All / Open / Done tabs kept in the URL (`/?status=open`), a one-line new-task form, a delete button per row and an error message for failed saves. The detail page's layout does not change.
  - A task with a temporary id shows without a link.
  - The simulation toolbar gets a "Saves" group with a "Slow saves" toggle and a "Fail next save" button.

### Dependencies

None added. The `ng-gyro` size limit goes from 5 kB to 5.5 kB (4.83 kB used today) for the pending list, targeting, re-applied updates and `getQueryData`. `ng-gyro/testing` stays at 10 kB.

## Testing Decisions

Two existing seams, no new one.

- **Seam 1: the public APIs of `ng-gyro` and `ng-gyro/testing`, in Vitest.** Host components read and mutate through the public entry points, with hand-settled fetches so every overlap is exact. It proves:
  - Types: Typed Tag inference, rejected shape mismatches, `invalidationOnly`, rejected `update` on a plain tag, and the inferred args and data of `update`, `getQueryData` and `optimistic`.
  - Targeting by query definition and by Typed Tag, joins, and unchanged entries that neither re-render nor refetch.
  - Mutations: instant change, rollback, no flash of the old value before the refetch, refetch on success and on failure, unsubscribed entries marked stale, a destroyed component, a throwing hook, and `reset()`.
  - Races: overlapping mutations settling in either order, a refetch or push landing while a mutation is pending, a confirmed update or direct write during a running fetch or a first load, a query opened while a mutation is pending, and an entry evicted while a mutation is pending.
  - `getQueryData` with and without pending changes in all three places.
  - The harness: optimistic data while a call is pending, then flushed or failed through `GyroTestingController`.
- **Seam 2: Playwright against the demo.** It proves instant edit, create and delete with slow saves on, a task moving between filters, rollback and the error message after a failed save, and a WebSocket push reaching the detail page and every filtered list with zero extra GETs.

The cache entry module also gets plain unit tests, written with the Task that builds it. The engine is still never tested directly. `pnpm size` checks both budgets.

**Prior art:** the public API specs for `setQueryData`, change channels and mutations, with their deferred and queued-query helpers; the change channel specs in `ng-gyro/testing`; the demo's realtime and task e2e specs, which count requests and assert on the page. The race scenarios on branch `proto/sync-model-spike` are a source of cases.

The Epic 5.2 tests that assert an aborted fetch, a cleared Trailing Refetch or the updater form of `setQueryData` are rewritten to the new behaviour.

## Out of Scope

- Cache updates on paginated queries, which Epic 7 builds.
- A manual `rollback` hook (ADR-0001).
- An `isOptimistic` signal, or any other marker of unconfirmed data on the query ref.
- Creating cache entries from an optimistic update.
- Optimistic hooks on actions, which never touch the cache.
- A way to run the `optimistic` hook alone, outside the component harness.
- Automatic field merging, a normalized entity cache, and untyped tag updates.
- Offline queues, automatic retries, and running mutations one after another.
- A joined query in the demo.

## Further Notes

- This reverses one Epic 5.2 behaviour: `setQueryData` no longer aborts a fetch in flight (ADR-0010). The 5.2 tests that assert the abort, and those using the updater form, change with it.
- Update functions can run more than once for the same change, so they must be pure. A temporary id for a new task is generated in the `optimistic` hook's body, not inside the function passed to `update`.
- The spike on branch `proto/sync-model-spike` proved the layered model under overlapping refetches and SSE events, and its scenarios are a source for the race tests. It kept confirmed changes as layers and had a `rollback` hook; this Epic does neither.
- Nothing is published yet, so breaking the current `setQueryData` signature affects only this repo.
