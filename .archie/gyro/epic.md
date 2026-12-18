# Gyro

An Angular library that gives any backend API one reactive, real-time-feeling interface. You define a Gyro API of queries, mutations and actions that call your backend. Components consume it through `injectQuery`, `injectMutation` and `injectAction`, and the engine keeps every query fresh. v1 targets REST and stays as light as possible.

## Decisions

- Public API: `injectQuery` / `injectMutation` / `injectAction` with `SKIP`, returning signal refs (`data`, `error`, `status`, `isLoading`; `isPending`, `lastResult`).
- One npm package, `ng-gyro`, with secondary entry points; the exact set is decided per transport.
- Angular CLI multi-project workspace with pnpm, no Nx.
- Angular 22+, zoneless, signals only; no rxjs in Gyro's code; other deps are chosen in design and must save far more than they weigh.
- Types come from pure inference, with no codegen in v1; validators are optional, through Standard Schema.
- Leading sync model: tag invalidation is the one primitive (mutations, change events and polling all invalidate; direct cache writes are optional); the spike confirms it before engine work.
- v1 transport: REST for data, with SSE and WS as change channels; GraphQL, tRPC and WS-as-data come later.
- v1 features: queries, mutations, actions, polling / onMutation / realtime strategies, optimistic updates, pagination.
- The fake backend is MSW only; a real test server is added only when an adapter needs one.
- `ng-gyro/testing` ships a component harness addressed by definition reference, plus a typed fake adapter for testing definitions.

## Research

- `.archie/research/mock-backend-for-integration-tests.md` — which tool can mock REST, GraphQL, tRPC, SSE and WS without a backend

## Children

1. `01-sync-model-spike` — throwaway prototype of tag invalidation against real-world REST + SSE/WS scenarios on MSW; confirms or amends the sync model.
2. `02-workspace` — Angular CLI + pnpm workspace, `ng-gyro` skeleton with entry points, demo app, MSW in dev/Vitest/Playwright, CI.
3. `03-core-engine` — inferred definitions, REST adapter, cache with dedup, `injectQuery` / `injectMutation` / `injectAction`, onMutation invalidation.
4. `04-testing-kit` — `ng-gyro/testing`: component harness and typed fake adapter.
5. `05-update-strategies` — polling, then SSE and WS change channels.
6. `06-optimistic-updates` — local cache writes on mutate, with rollback on failure.
7. `07-pagination` — paginated queries over REST.
8. `08-release` — publishing `ng-gyro` to npm, versioning, packaging smoke test, docs.
