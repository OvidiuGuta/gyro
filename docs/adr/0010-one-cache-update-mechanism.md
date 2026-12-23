# Optimistic updates and channel pushes are one mechanism

A mutation's optimistic write and a channel's push are both a function applied to cached data; they differ only in whether the server has confirmed it. So there is one Cache Update, `update(queryOrTag, fn)`, offered in a mutation's `optimistic` hook, in channel handlers and on `injectGyro()`. A pending update is folded on top of `serverData`, and a confirmed one is applied to `serverData` itself. A channel push is confirmed from the start; a mutation's update becomes confirmed when the mutation succeeds, and is removed when it fails. We chose this over a mutations-only helper beside a separate direct-write path, because one path is less code and lets a push reach many entries safely. Decided while scoping Epic 6, 2026-12-23.

## Consequences

- A confirmed update never cancels a fetch in flight. It is applied again on top of that fetch's result, so neither the update nor the fetch's other changes are lost. This reverses Epic 5.2, where `setQueryData` aborted the fetch.
- An update arriving during a query's first load is applied when the data lands, so an update function never receives `undefined`.
- Update functions can run more than once, so they must be pure. Values such as a temporary id are generated outside them.
- Entries patched by a mutation are always refetched once it settles, on success or failure. A channel push triggers no refetch.
- Pending updates live in one engine-wide list (ADR-0001), so a query first opened while a mutation is pending shows the change too.
- `getQueryData` reads the layer its caller writes to: a mutation's `optimistic` hook sees pending changes, while channels and `injectGyro()` see server data only. Otherwise a channel could read a guess and write it back as confirmed, where no rollback can remove it.
- Data is immutable. An update returns new data, or the same reference when nothing changed; an array whose items are all the same references also counts as unchanged, so a `map` or `filter` that touched nothing causes no refetch.
