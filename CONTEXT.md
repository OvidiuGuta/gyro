# Gyro — Project Context & Domain Glossary

Gyro (`ng-gyro`) is an Angular library that gives any backend API a reactive, real-time-feeling interface using pure TypeScript inference, signals, and zero RxJS. v1 targets REST for data fetching with SSE and WebSocket as realtime change channels.

## Core Architecture Decisions

- **Sync model:** Tag invalidation is the single synchronization primitive across mutations, polling, SSE invalidations, and paginated feeds, complemented by optional direct cache writes (`setQueryData`) for WebSocket push payloads. See [`docs/adr/0001-tag-invalidation-sync-model.md`](docs/adr/0001-tag-invalidation-sync-model.md).
- **Public Angular surface:** `injectQuery`, `injectMutation`, and `injectAction` with `SKIP`, returning signal refs (`data`, `error`, `status`, `isLoading`; `isPending`, `lastResult`).
- **Type safety:** Pure TypeScript inference with no codegen in v1; optional runtime validation via Standard Schema.
- **Testing & mocking:** MSW is the sole mock backend (`http`, `sse`, `ws`), through one private, shared set of handlers on the task domain used by the demo app, Vitest and Playwright. Library tests run in Vitest on Node with jsdom for speed; real browser transports are covered only by Playwright e2e against the demo app.

---

## Domain Glossary

- **Tag:** A branded string token produced by `defineTag` that associates cached queries with domain invalidation scopes.
- **Static Tag:** A zero-argument tag factory representing a broad domain slice (for example, `taskTags.all()`, `taskTags.summary()`).
- **Parameterized Tag:** A typed tag factory accepting domain arguments to scope invalidation narrowly (for example, `taskTags.byId(id)`, `taskTags.byStatus(status)`).
- **Query Definition (`defineQuery`):** A declaration of a read operation, identified by its module export (no string key), with an optional `tags` resolver, optional `pollIntervalMs`, optional result `schema`, and a typed `handler` function `(args, ctx)`.
- **Handler:** The function `(args, ctx)` every query, mutation and action definition wraps, returning a `Promise` or structural `Subscribable` (such as an Angular `HttpClient` Observable); the engine calls it and never performs a request itself. _Avoid_: fetch, fetcher, mutate, execute.
- **Setup Factory:** The optional function a definition takes in place of its config, run once per root injector so the definition can `inject()` services before returning its config. _Avoid_: definition service, API factory.
- **Paginated Query Definition (`definePaginatedQuery`):** A declaration of a cursor-paginated read operation specifying `fetchPage`, `getItems`, `getNextCursor`, and optional `getItemId` deduplication.
- **Mutation Definition (`defineMutation`):** A declaration of a write operation specifying a `handler`, `invalidates` (tags to invalidate on success), and optional `optimistic` / `rollback` hooks.
- **Action Definition (`defineAction`):** A declaration of a one-off call that never touches the cache: no tags, no invalidation, no optimistic hooks (for example, a file download or upload). _Avoid_: command, effect.
- **Change Channel (`defineChannel`):** A transport-agnostic, root-registered declaration that separates an app-owned connection (`connect`) from Gyro event handling (`onEvent`), feeding coalesced tag invalidations, direct cache writes (`setQueryData`), and reconnect catch-up into the engine. _Avoid_: transport adapter, socket client, stream connector.
- **Cache Entry:** The shared reactive record for a `(definition, serializedArgs)` pair, holding authoritative `serverData`, a monotonic `serverVersion`, active subscriber tracking, in-flight request state, and reactive signals.
- **Tag Index:** The reverse map from `Tag` to the set of matching `cacheKey`s used to resolve invalidations in O(matching entries).
- **Invalidation:** Marking matching cache entries stale and triggering a coordinated refetch for every matching entry that currently has active subscribers (unsubscribed entries are marked `stale` with zero background fetches).
- **Coalescing Window:** A short debounce/batching window (`coalesceMs`) that merges rapid invalidation events (such as SSE bursts) into a single invalidation flush.
- **Trailing Refetch:** A per-entry flag (`pendingRefetch`) set when an invalidation arrives while a fetch is already in flight, ensuring at most one follow-up fetch runs after the in-flight request settles so no server update is lost and no parallel duplicate request is issued.
- **Direct Cache Write (`setQueryData`):** Writing a payload directly into a cache entry's authoritative `serverData` (incrementing `serverVersion`) without issuing a REST refetch — the primary mechanism for WebSocket push updates.
- **Optimistic Layer:** A pending or committed client-side transform stacked on top of a cache entry's authoritative `serverData`. Effective signal values are computed by folding active layers over `serverData`, allowing clean rollback on failure without clobbering newer server state.
- **Server Version Guard:** The monotonic `serverVersion` check that prevents a failed mutation's rollback hook from overwriting `serverData` that has already advanced due to an overlapping refetch or SSE invalidation.
- **Sequential Cursor-Chain Revalidation:** The pagination invalidation strategy that re-fetches pages `1..maxSubscribedDepth` sequentially from the initial cursor, preserving page-boundary consistency (zero duplicates, zero dropped items) while leaving unsubscribed tail pages untouched.
- **Event-to-Fetch Timeline:** The structured chronological log of subscriptions, cache hits, deduplicated joins, invalidations, coalesced bursts, optimistic transitions, and network fetches used to inspect and verify sync behavior.
