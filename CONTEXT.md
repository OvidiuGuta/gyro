# Gyro — Project Context & Domain Glossary

Gyro (`ng-gyro`) is an Angular library that gives any backend API a reactive, real-time-feeling interface using pure TypeScript inference, signals, and zero RxJS. v1 targets REST for data fetching with SSE and WebSocket as realtime change channels.

## Core Architecture Decisions

- **Sync model:** Tag invalidation is the single synchronization primitive across mutations, polling, SSE invalidations, and paginated feeds, complemented by Cache Updates (`update`) for optimistic mutations and channel pushes. See [`docs/adr/0001-tag-invalidation-sync-model.md`](docs/adr/0001-tag-invalidation-sync-model.md).
- **Public Angular surface:** `injectQuery`, `injectPaginatedQuery`, `injectMutation`, and `injectAction` with `SKIP`, returning signal refs (`data`, `error`, `status`, `isLoading`; `isPending`, `lastResult`).
- **Type safety:** Pure TypeScript inference with no codegen in v1; optional runtime validation via Standard Schema.
- **Testing & mocking:** MSW is the sole mock backend (`http`, `sse`, `ws`), through one private, shared set of handlers on the task domain used by the demo app, Vitest and Playwright. Library tests run in Vitest on Node with jsdom for speed; real browser transports are covered only by Playwright e2e against the demo app.

---

## Domain Glossary

- **Tag:** A branded string token produced by `defineTag` that associates cached queries with domain invalidation scopes.
- **Static Tag:** A zero-argument tag factory representing a broad domain slice (for example, `taskTags.all()`, `taskTags.summary()`).
- **Parameterized Tag:** A typed tag factory accepting domain arguments to scope invalidation narrowly (for example, `taskTags.byId(id)`, `taskTags.byStatus(status)`).
- **Typed Tag:** A tag that declares the data type its queries cache (for example, `Task`), so a Cache Update can target every entry carrying it. A query caching another shape carries it as **invalidation only**. See [`docs/adr/0009-typed-tags-for-cache-updates.md`](docs/adr/0009-typed-tags-for-cache-updates.md). _Avoid_: entity, entity tag.
- **Query Definition (`defineQuery`):** A declaration of a read operation, identified by its module export (no string key), with an optional `tags` resolver, optional `pollIntervalMs`, optional result `schema`, and a typed `handler` function `(args, ctx)`.
- **Handler:** The function `(args, ctx)` every query, mutation and action definition wraps, returning a `Promise` or structural `Subscribable` (such as an Angular `HttpClient` Observable); the engine calls it and never performs a request itself. _Avoid_: fetch, fetcher, mutate, execute.
- **Setup Factory:** The optional function a definition takes in place of its config, run once per root injector so the definition can `inject()` services before returning its config. _Avoid_: definition service, API factory.
- **Paginated Query Definition (`definePaginatedQuery`):** A declaration of a read operation that loads one growing list a page at a time. It says where the items sit in each Page Result and what the next Page is, or that the list has ended. See [`docs/adr/0011-paginated-list-is-one-cache-entry.md`](docs/adr/0011-paginated-list-is-one-cache-entry.md). _Avoid_: infinite query, feed.
- **Page:** The typed value that says which page of a paginated query to load, such as a cursor, a page number or `{ skip, take }`. Its meaning belongs to the definition; Gyro only passes it along. _Avoid_: page param, page token, cursor (for the general concept).
- **Page Result:** What a paginated query's handler returns for one Page, as the server sent it, including anything beside the items such as an optional total. _Avoid_: page (for the response).
- **Mutation Definition (`defineMutation`):** A declaration of a write operation specifying a `handler`, `invalidates` (tags to invalidate on success), and an optional `optimistic` hook. Rollback is automatic.
- **Action Definition (`defineAction`):** A declaration of a one-off call that never touches the cache: no tags, no invalidation, no optimistic hooks (for example, a file download or upload). _Avoid_: command, effect.
- **Change Channel (`defineChannel`):** A transport-agnostic, root-registered declaration that separates an app-owned connection (`connect`) from Gyro event handling (`onEvent`), feeding coalesced tag invalidations, Cache Updates, direct cache writes (`setQueryData`), and reconnect catch-up into the engine. _Avoid_: transport adapter, socket client, stream connector.
- **Cache Entry:** The shared reactive record for a `(definition, serializedArgs)` pair, holding authoritative `serverData`, active subscriber tracking, in-flight request state, and reactive signals.
- **Tag Index:** The reverse map from `Tag` to the set of matching `cacheKey`s used to resolve invalidations in O(matching entries).
- **Invalidation:** Marking matching cache entries stale and triggering a coordinated refetch for every matching entry that currently has active subscribers (unsubscribed entries are marked `stale` with zero background fetches).
- **Coalescing Window:** A short debounce/batching window (`coalesceMs`) that merges rapid invalidation events (such as SSE bursts) into a single invalidation flush.
- **Trailing Refetch:** A per-entry flag (`pendingRefetch`) set when an invalidation arrives while a fetch is already in flight, ensuring at most one follow-up fetch runs after the in-flight request settles so no server update is lost and no parallel duplicate request is issued.
- **Cache Read (`getQueryData`):** The data of one exact cache entry, or `undefined` if it isn't cached. It includes Pending Updates only inside a mutation's `optimistic` hook. See [`docs/adr/0010-one-cache-update-mechanism.md`](docs/adr/0010-one-cache-update-mechanism.md).
- **Direct Cache Write (`setQueryData`):** Providing the full value of one exact cache entry, creating the entry if it isn't cached. Changing data that is already cached is a Cache Update.
- **Pending Update:** A Cache Update from a mutation that has not settled. A query's data is the Pending Updates that target it folded over `serverData`, so removing them is the rollback. _Avoid_: optimistic layer.
- **Cache Update (`update`):** A pure function applied to cached data, targeting every cached entry of one query definition or every entry carrying a Typed Tag. It is *pending* while a mutation is unsettled and *confirmed* once the server has accepted it or pushed it. See [`docs/adr/0010-one-cache-update-mechanism.md`](docs/adr/0010-one-cache-update-mechanism.md). _Avoid_: patch, merge, resolver.
- **Sequential Page Revalidation:** Refreshing a paginated list by refetching its loaded pages in order from the first one, each Page worked out from the result before it, so shifted boundaries give no duplicates and no gaps. _Avoid_: cursor-chain revalidation.
- **Event-to-Fetch Timeline:** The structured chronological log of subscriptions, cache hits, deduplicated joins, invalidations, coalesced bursts, optimistic transitions, and network fetches used to inspect and verify sync behavior.
