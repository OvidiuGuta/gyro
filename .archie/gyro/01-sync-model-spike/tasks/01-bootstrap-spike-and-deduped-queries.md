# 01 — Bootstrap spike branch, MSW task backend and deduped queries

**Epic:** 1
**Status:** todo
**Label:** ready-for-agent
**Blocked by:** None — can start immediately
**Integration:** deferred to #7
**Builds:** Throwaway dev-only toolchain (Vite, Vitest Browser Mode with Playwright Chromium, TypeScript, MSW 3) on branch `proto/sync-model-spike`; shared task-tracker model and resettable in-memory MSW REST store (`GET /api/tasks`, `GET /api/tasks/:id`, `GET /api/tasks/summary`, `POST`/`PATCH`/`DELETE /api/tasks`); framework-free authoring surface (`defineTag`, `defineQuery`, `defineMutation` grouped into a plain `api` object) and spike client (`client.query`) with lightweight reactive signals, active-subscriber tracking, in-flight request deduplication and event-to-fetch timeline emission; upfront failure criteria for all four stress scenarios.

**Demoable outcome:** On branch `proto/sync-model-spike`, two subscribers reading the same typed task query through the spike client against the MSW REST backend trigger a single network request and stay synchronized through shared reactive signal state, with upfront stress-test failure criteria recorded.

- [ ] Branch `proto/sync-model-spike` boots the Vite dev server and Vitest Browser Mode (Chromium) cleanly with MSW 3 intercepting REST requests against a resettable in-memory task store.
- [ ] Queries, mutations and static or parameterized tags are authored through `defineTag`, `defineQuery` and `defineMutation` with pure TypeScript type inference (no manual type annotations at call sites and no codegen).
- [ ] Subscribing two independent readers to the same query and arguments fires exactly one REST request and updates both readers' reactive signals (`data`, `error`, `status`, `isLoading`) from the shared cache entry.
- [ ] Unsubscribing all readers drops active subscriber tracking cleanly without leaving dangling work.
- [ ] The spike client records a structured event-to-fetch timeline for every subscription, cache hit, deduplicated join and network fetch.
- [ ] Upfront pass/fail criteria for all four stress cases (filtered over-invalidation, SSE bursts, optimistic rollback races and multi-page pagination) are documented before stress-testing begins.
