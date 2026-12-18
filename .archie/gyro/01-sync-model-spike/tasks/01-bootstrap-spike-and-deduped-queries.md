# 01 — Bootstrap spike branch, MSW task backend and deduped queries

**Epic:** 1
**Status:** done
**Label:** ready-for-agent
**Blocked by:** None — can start immediately
**Integration:** deferred to #7
**Builds:** Throwaway dev-only toolchain (Vite, Vitest Browser Mode with Playwright Chromium, TypeScript, MSW 3) on branch `proto/sync-model-spike`; shared task-tracker model and resettable in-memory MSW REST store (`GET /api/tasks`, `GET /api/tasks/:id`, `GET /api/tasks/summary`, `POST`/`PATCH`/`DELETE /api/tasks`); framework-free authoring surface (`defineTag`, `defineQuery`, `defineMutation` grouped into a plain `api` object) and spike client (`client.query`) with lightweight reactive signals, active-subscriber tracking, in-flight request deduplication and event-to-fetch timeline emission; upfront failure criteria for all four stress scenarios.

**Demoable outcome:** On branch `proto/sync-model-spike`, two subscribers reading the same typed task query through the spike client against the MSW REST backend trigger a single network request and stay synchronized through shared reactive signal state, with upfront stress-test failure criteria recorded.

- [x] Branch `proto/sync-model-spike` boots the Vite dev server and Vitest Browser Mode (Chromium) cleanly with MSW 3 intercepting REST requests against a resettable in-memory task store.
- [x] Queries, mutations and static or parameterized tags are authored through `defineTag`, `defineQuery` and `defineMutation` with pure TypeScript type inference (no manual type annotations at call sites and no codegen).
- [x] Subscribing two independent readers to the same query and arguments fires exactly one REST request and updates both readers' reactive signals (`data`, `error`, `status`, `isLoading`) from the shared cache entry.
- [x] Unsubscribing all readers drops active subscriber tracking cleanly without leaving dangling work.
- [x] The spike client records a structured event-to-fetch timeline for every subscription, cache hit, deduplicated join and network fetch.
- [x] Upfront pass/fail criteria for all four stress cases (filtered over-invalidation, SSE bursts, optimistic rollback races and multi-page pagination) are documented before stress-testing begins.

## Proof

_Built on:_ 5383474af13445f7ce3d38a9034f64ef5acb53ee

- Branch `proto/sync-model-spike` boots the Vite dev server and Vitest Browser Mode (Chromium) cleanly with MSW 3 intercepting REST requests against a resettable in-memory task store — test: `src/mock/task-store.spec.ts` › `lists tasks with status filtering and cursor pagination` and `returns task detail, summary, and supports create/patch/delete with reset`, passing in Vitest Browser Mode (Chromium)
- Queries, mutations and static or parameterized tags are authored through `defineTag`, `defineQuery` and `defineMutation` with pure TypeScript type inference — test: `src/engine/define.spec.ts` › `creates static and parameterized tags with inferred types`, `infers query and mutation argument and return types without manual annotations`, `exposes the typed task-tracker domain api object`, and `src/engine/client.spec.ts` › `infers zero-arg and parameterized queries cleanly at call sites`, passing (`tsc --noEmit` green)
- Subscribing two independent readers to the same query and arguments fires exactly one REST request and updates both readers' reactive signals (`data`, `error`, `status`, `isLoading`) from the shared cache entry — test: `src/engine/client.spec.ts` › `deduplicates two concurrent subscribers to the same query and synchronizes their reactive signals` and `propagates fetch errors to shared subscribers and records fetch:error in the timeline`, passing
- Unsubscribing all readers drops active subscriber tracking cleanly without leaving dangling work — test: `src/engine/client.spec.ts` › `drops active subscriber tracking and aborts dangling in-flight work when all readers unsubscribe`, passing
- The spike client records a structured event-to-fetch timeline for every subscription, cache hit, deduplicated join and network fetch — test: `src/engine/client.spec.ts` › `deduplicates two concurrent subscribers to the same query and synchronizes their reactive signals` and `drops active subscriber tracking and aborts dangling in-flight work when all readers unsubscribe`, passing
- Upfront pass/fail criteria for all four stress cases are documented before stress-testing begins — diff: `docs/stress-criteria.md:1-66`, defines explicit pass/fail conditions for filtered over-invalidation, SSE bursts, optimistic rollback races, multi-page pagination, and authoring ergonomics · not driven (prose documentation)
