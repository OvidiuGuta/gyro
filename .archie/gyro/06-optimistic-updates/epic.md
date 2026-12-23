# Optimistic updates

**Status:** ready-for-review

One way to change cached data, `update(queryOrTag, fn)`, shared by mutations, channels and `injectGyro()`. A mutation's updates show immediately, roll back on failure, and are always confirmed by a refetch.

## Decisions

- Optimistic updates and channel pushes are one Cache Update mechanism; a confirmed update never cancels a fetch in flight (ADR-0010).
- `update` targets every cached entry of a query definition, or every entry carrying a Typed Tag, with shape mismatches rejected by the compiler (ADR-0009).
- `defineMutation` gets an optional `optimistic` hook; rollback is automatic, with no `rollback` hook (ADR-0001).
- Entries a mutation patched are always refetched once it settles, on success or failure; `invalidates` still runs on success only.
- `update` never creates entries; an update arriving during a first load is applied when the data lands.
- `setQueryData` takes only a value, for one exact entry, and can create it; its updater form is removed.
- `getQueryData` reads one exact entry wherever `update` is offered; it includes pending changes only inside `optimistic` (ADR-0010, added in design).
- No `isOptimistic` signal on the query ref.
- No new testing API; the component harness already covers optimistic flows, proven by our own tests.
- The demo gets optimistic edit, create and delete, filtered lists, and "slow" and "fail next save" controls, proven in Playwright; the WebSocket channel moves to `update`.
- Joins and race conditions are proven in Vitest only.
- Paginated queries are out of scope, left to Epic 7.
