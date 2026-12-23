# ADR-0001: Tag Invalidation as Gyro's Single Synchronization Primitive

**Status:** Accepted  
**Date:** 2026-12-18  
**Epic:** 1 (`01-sync-model-spike`)  
**Evidence:** [`docs/stress-criteria.md`](../stress-criteria.md), [`docs/sync-model-verdict.md`](../sync-model-verdict.md), runnable prototype preserved on branch `proto/sync-model-spike`.

---

## Context

Gyro provides a framework-native reactive data layer over REST APIs (with SSE and WebSocket as realtime change channels) using pure TypeScript inference and zero codegen. Before scaffolding the Angular workspace and building the core engine, we needed to validate whether **tag invalidation** can serve as the single synchronization primitive across:

- shared-cache queries and in-flight request deduplication,
- mutation-driven cross-query freshness,
- interval polling,
- realtime SSE invalidation streams and WebSocket push updates,
- optimistic updates with failure rollback under concurrent network events, and
- multi-page cursor-paginated feeds.

We built a throwaway, framework-free TypeScript spike on branch `proto/sync-model-spike` backed by MSW 3 (`http`, `sse`, `ws`) and verified 8 deterministic Chromium scenarios (4 baseline + 4 stress cases) against upfront failure criteria.

---

## Decision

**Adopt tag invalidation as Gyro's single synchronization primitive, with optional direct cache writes (`setQueryData`) and four structural amendments proven by the spike:**

1. **Typed Tag Factories (`defineTag`):**
   - Queries and paginated queries declare static (`taskTags.all()`) and/or parameterized (`taskTags.byId(id)`, `taskTags.byStatus(status)`) branded tags resolved from their typed arguments.
   - Mutations declare `invalidates(args, result)` returning the affected tags; the client resolves matching cache entries via a tag-to-cacheKey index.
   - Unsubscribed cached entries matching an invalidated tag are marked `stale` without triggering background network requests; active subscribed entries refetch in one coordinated pass.
   - Filtered list queries that must not refetch on unrelated filter mutations subscribe to their parameterized filter tag (e.g., `byStatus(status)`) rather than a coarse collection tag.

2. **Two-Stage Invalidation Coalescing & Trailing Refetch:**
   - Realtime invalidation sources (such as SSE) pass through a configurable **coalescing window** (`coalesceMs`) that merges bursts of tags into a single invalidation flush.
   - If a cache entry already has an in-flight request when an invalidation arrives, the engine sets a per-entry `pendingRefetch` flag rather than issuing a parallel fetch or dropping the event. When the in-flight request settles, at most **one trailing refetch** executes.
   - Polling plugs into the same invalidation entry point with non-trailing coalescing: if a fetch is already in flight when a poll tick fires, the tick is coalesced without queuing a trailing fetch, and the timer stops immediately when subscriber count drops to zero.

3. **Layered Optimistic State:**
   - Every cache entry stores authoritative `serverData`. Updates from unsettled mutations sit in one ordered list in the engine, not on the entries.
   - Effective signal data is derived by folding the pending updates that target the entry over its `serverData`.
   - WebSocket push payloads are applied with a Cache Update (`update`), a function run on every entry it targets. A direct cache write (`setQueryData`) provides the full value of one exact entry. Both change `serverData` without issuing a REST refetch, and share one mechanism with optimistic updates (ADR-0010).
   - When an optimistic mutation fails, removing its pending updates automatically reveals the latest `serverData` — preventing stale pre-mutation snapshots from clobbering newer server truth delivered by overlapping refetches or SSE invalidations. Removing them is the whole rollback: there is no manual `rollback` hook, since it would have nothing left to undo and could only overwrite newer server data (amended while scoping Epic 6, 2026-12-23).
   - The spike kept a list of layers and a `serverVersion` on each entry. One engine-wide list replaced the layers because it is less code and covers entries created while a mutation is pending; `serverVersion` was dropped because nothing needs to compare it (amended while designing Epic 6, 2026-12-23).

4. **Sequential Page Revalidation:**
   - A paginated list is one cache entry that owns its loaded depth (ADR-0011). The spike tracked depth per subscriber (`Map<subscriberId, pageCount>`); that part is superseded (Epic 7, 2026-12-23).
   - On tag invalidation, the engine revalidates the loaded pages sequentially from the first one so shifted page boundaries produce zero duplicate items and zero dropped items.
   - Optional `getItemId` deduplication guards against server-side drift between sequential page requests.

---

## Consequences

### Positive
- **One unified mental model:** Mutations, polling, SSE invalidations, and paginated feeds all share one tag index, one deduplication path, and one lifecycle.
- **Pure TypeScript inference holds:** `defineTag`, `defineQuery`, `definePaginatedQuery`, and `defineMutation` infer argument, response, item, and cursor types at call sites without manual generic annotations or codegen.
- **Race-safe by construction:** Burst coalescing, trailing refetches, and layered optimistic state eliminate thundering herds and rollback corruption without requiring a normalized entity cache.

### Trade-offs & Follow-Up Obligations
- **Tag design discipline for filtered views:** Avoiding over-invalidation requires authors to choose fine-grained parameterized tags for filtered lists and invalidate both source and destination filter tags on attribute-changing mutations.
- **Optimistic multi-list patching ergonomics (Epic 6):** Patching multiple filtered list caches by hand is verbose, so `update` changes every cached entry of a query definition or Typed Tag in one call (ADR-0009).
- **O(N) sequential revalidation cost for deep feeds (Epic 7):** Sequential cursor-chain revalidation scales linearly with loaded page depth (`N` HTTP requests). Epic 7 ships without a bound, since `update` lets a channel push change a deep list with no refetch and a bound can be added later (settled while scoping Epic 7, 2026-12-23).
- **Throwaway spike isolation:** All spike code, Vite/Playwright spike tooling, and the interactive playground remain preserved on branch `proto/sync-model-spike`; `main` receives only this ADR, the verdict, `CONTEXT.md`, and planning records so `02-workspace` starts clean.
