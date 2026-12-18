# Spec: Sync model spike

**Epic:** 1

## Problem Statement

Gyro's leading sync model treats tag invalidation as the single primitive behind mutation updates, polling and realtime change channels (with optional direct cache writes). That model underpins the core engine, update strategies, optimistic updates, pagination and testing kit, yet committing to it before seeing it under real pressure risks building the library on a contract that causes excessive refetches, breaks under event bursts or optimistic races, clashes with paginated feeds, or forces verbose, error-prone tag declarations on library users.

## Solution

Build a small, framework-free TypeScript throwaway prototype of tag invalidation over one realistic task-tracker domain backed by MSW (`http`, `sse`, `ws`). Express the domain through realistic, type-inferred query and mutation definitions so authoring ergonomics can be judged alongside runtime behavior. Exercise 8 scenarios — 4 baseline flows and 4 explicit stress cases with upfront failure criteria — through both deterministic scripted scenario runs with readable timeline traces and an interactive browser playground using real browser `EventSource` and `WebSocket`. Once the author reviews the results and signs off, record the confirmed or amended sync model as an Architecture Decision Record and update the project glossary, preserve the prototype on a `proto/` git branch for future reference, and leave the main branch clean for workspace setup.

## User Stories

1. As a library author, I want explicit upfront failure criteria for every known weak spot of tag invalidation (over-invalidation, event bursts, optimistic races, multi-page pagination, and authoring boilerplate), so that the spike can genuinely fail and force model amendments rather than merely confirming assumptions.
2. As a library author, I want one shared realistic domain (tasks with filtered lists, detail views, aggregate counts and a paginated feed) mocked through MSW REST, SSE and WebSocket handlers, so that cross-query invalidation behaves like a real application without building a dedicated backend.
3. As a library author, I want to author the domain's queries, mutations, static tags, parameterized tags and invalidations with pure TypeScript type inference, so that I can judge whether declaring and maintaining tags feels clean and type-safe or verbose and brittle.
4. As a library author, I want a minimal framework-free reactive cache engine with active-subscriber tracking, in-flight request deduplication, tag indexing, tag invalidation and direct cache writes, so that the sync mechanics can be proven before scaffolding Angular.
5. As a library author, I want a baseline shared-cache and deduplication scenario where multiple subscribers read the same query and trigger only one network request, so that I can verify deduplication and shared reactive updates.
6. As a library author, I want a baseline cross-query mutation scenario where editing or creating a task invalidates its detail query, relevant list queries and summary count in one flow, so that I can verify core mutation-driven freshness.
7. As a library author, I want a baseline polling scenario where an active query refreshes on a configured interval, coalesces with in-flight fetches and stops polling when unsubscribed, so that I can verify polling plugs into the same invalidation primitive.
8. As a library author, I want a baseline realtime scenario where an SSE stream emits stale-tag events that trigger refetches and a WebSocket channel pushes updated payloads directly into the cache without refetching, so that I can verify both invalidation-driven and push-data realtime paths side by side.
9. As a library author, I want a filtered over-invalidation stress scenario with multiple filtered task lists (such as open versus completed tasks), so that I can observe unnecessary refetches from coarse tags and weigh the authoring cost of finer-grained tags.
10. As a library author, I want an SSE event-burst stress scenario that fires a rapid volley of invalidation events, so that I can verify whether coalescing and deduplication prevent a thundering herd of duplicate requests.
11. As a library author, I want an optimistic-update race stress scenario where an optimistic write fails and rolls back while an in-flight refetch or incoming SSE invalidation overlaps it, so that I can verify the cache never settles on stale or corrupted state.
12. As a library author, I want a multi-page paginated list stress scenario where inserting, editing or deleting a task invalidates a feed with several loaded pages, so that I can evaluate how tag invalidation handles multi-page consistency without surprising refetch storms or drift.
13. As a library author, I want scripted scenario runs that execute all 8 scenarios deterministically, assert exact fetch counts, cache states and race outcomes against the upfront criteria, and print readable event-to-fetch timelines, so that tight timing races are proven reliably.
14. As a library author, I want an interactive browser playground powered by MSW with real browser `EventSource` and `WebSocket` where I can trigger each scenario, fire bursts, simulate optimistic failures and watch active queries, cache entries, tag indexes and network calls live, so that I can feel the real-time behavior and reason about it visually.
15. As a library author, I want a concise verdict summarizing what held, what failed and any structural amendments needed for tag invalidation, so that the sync model decision is backed by observed evidence.
16. As a library author, I want the confirmed or amended sync model recorded as an Architecture Decision Record and any settled domain terms added to the project glossary on sign-off, so that the core engine and all subsequent Epics inherit the proven contract.
17. As a library author, I want the throwaway spike code preserved on a `proto/` git branch and removed from the main branch after sign-off, so that the prototype stays reachable for future reference while workspace setup starts from a clean repository.

## Implementation Decisions

- **Data:** One shared task-tracker model (`Task { id, title, status: 'open' | 'done', updatedAt, version }`) stored in a resettable in-memory MSW store behind REST endpoints (`GET /api/tasks` supporting `status`, `cursor` and `limit`, `GET /api/tasks/:id`, `GET /api/tasks/summary`, `POST /api/tasks`, `PATCH /api/tasks/:id`, `DELETE /api/tasks/:id`). Realtime channels use domain-level happy-path messages mapped on the client: SSE (`GET /api/events`) emits `{ type: 'invalidate', tags: string[] }`, and WebSocket (`ws/updates`) emits domain update events (such as `{ type: 'taskUpdated', task }`) mapped to `client.setQueryData` or `client.invalidate`. Upfront failure criteria for the four stress scenarios: editing an `open` task's title must not refetch a `status=done` list (or any extra fetch is logged and measured against finer-grained tags); a 10-event SSE burst within 50ms must coalesce into at most 1 refetch when idle (or at most 1 trailing refetch if already in flight); a failed optimistic write overlapping an in-flight refetch or SSE invalidation must settle on latest server truth with no stale or optimistic leakage; mutating a task with 3 loaded pages must keep loaded pages consistent without duplicates, dropped items or unsubscribed-page refetches.
- **Contract:** Framework-free TypeScript authoring surface with pure type inference: `defineTag` typed tag factories (static and parameterized, such as `taskTags.all()`, `taskTags.byId(id)`, `taskTags.byStatus(status)`), `defineQuery` (`tags`, optional polling/realtime strategy, `fetch`), and `defineMutation` (`invalidates`, optional optimistic update/rollback hooks, `mutate`), grouped into a plain `api` object and consumed via a spike client (`client.query`, `client.mutate`, `client.invalidate`, `client.setQueryData`, plus SSE and WebSocket channel connectors) returning lightweight reactive signals (`data`, `error`, `status`, `isLoading`) and emitting a structured event-to-fetch timeline.
- **Structure:** Developed directly on git branch `proto/sync-model-spike` as a self-contained throwaway spike organized into four modules: sync engine core (signals, cache, dedup, tag index, invalidation/coalescing, optimistic rollback, paginated cache handling), domain API + MSW mock backend, scripted scenario runner covering all 8 scenarios, and a thin interactive browser playground wired to the same client and MSW worker. On sign-off, only the Architecture Decision Record, project glossary updates and planning records land on `main`; the runnable prototype remains on `proto/sync-model-spike`.
- **Dependencies:** Throwaway dev-only toolchain — Vite, Vitest Browser Mode (Playwright Chromium provider), TypeScript and MSW 3 (`http`, `sse`, `ws`, `setupWorker`). None of these dependencies outlive the spike on `main`.

## Testing Decisions

- **Seam:** One integration seam at the public spike client (`client.query`, `client.mutate`, SSE and WebSocket channel connectors) running against real MSW `http`, `sse` and `ws` handlers inside Vitest Browser Mode (real Chromium `fetch`, `EventSource` and `WebSocket`). All 8 scenarios (4 baseline + 4 stress cases) drive the public client and MSW controls, asserting only on observable signal values, recorded network request counts and the emitted event-to-fetch timeline — never reaching into internal cache maps or tag indexes. The interactive browser playground reuses the same client and MSW worker and is verified manually by eye.
- **Prior art:** None yet — this is the first executable code in the repository.

## Out of Scope

- Angular integration, Angular CLI workspace setup, dependency injection (`injectQuery`, `injectMutation`, `injectAction`), `DestroyRef` cleanup and zoneless change detection (deferred to the workspace and core-engine Epics).
- Production packaging, bundle-size optimization, error-handling polish and published public API stability.
- GraphQL, tRPC and WebSocket-as-data-transport adapters (all v1 data fetching is REST; SSE and WebSocket are change channels only).
- Comparing tag invalidation side by side against a normalized entity cache or a separate key-only engine.
- A real backend server process, cross-tab shared server state, and infrastructure-level TCP/proxy failure testing.
- Standard Schema runtime validators and consumer testing harnesses.

## Further Notes

- Inherited constraints from the root Epic: pure TypeScript inference with no codegen, zero RxJS, REST for data with SSE and WebSocket as change channels, and MSW as the sole mock backend.
- Prior mock-backend research established that MSW natively intercepts `http`, `ws` and `sse` in the browser, while plain Node lacks a stable global `EventSource` for `sse()` — a key reason the spike exercises real browser `EventSource` and `WebSocket` in the interactive playground.
- Every Epic after workspace setup (core engine, testing kit, update strategies, optimistic updates and pagination) depends on the sync model contract confirmed or amended by this spike.
