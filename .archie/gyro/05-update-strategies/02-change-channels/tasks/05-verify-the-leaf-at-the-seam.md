# 05 — Verify the leaf at the seam

**Epic:** 5.2
**Status:** todo
**Label:** ready-for-agent
**Blocked by:** #1, #2, #3, #4
**Integration:** this Task
**Builds:** Seam 1 (`ng-gyro` and `ng-gyro/testing` public APIs in Vitest via `TestBed` host-component specs, fake timers, SSR `PLATFORM_ID`, `expectTypeOf`, and `pnpm size`) and Seam 2 (Playwright e2e against the demo app with MSW browser worker proving real `EventSource` and `WebSocket` transports)

**Demoable outcome:** All 17 User Stories of `gyro.5.2` are proven end to end across Seam 1 (Vitest `TestBed` + `ng-gyro/testing` + `expectTypeOf` + `pnpm size`) and Seam 2 (Playwright e2e against the demo app with real browser SSE and WebSocket over MSW), with every workspace quality gate green.

- [ ] End-to-end `TestBed` host-component Vitest specs prove `setQueryData` (on `injectGyro()` and channel `ctx`), `defineChannel` (direct and Setup Factory), `provideGyro({ channels })` (zero, one, or multiple channels), subscriber-gated connect/persist/reset/destroy/reconnect lifecycle, SSR no-op, fixed-window `coalesceMs` (default `50` ms, custom, `0` immediate, 10x burst collapse, bounded latency, Trailing Refetch), `reconnect()` (`reconnectTags` and omitted = all cached entries with idle marked `stale` and zero background fetches), and `provideGyroTesting` + `GyroTestingController.channel(def)` strict interception and error cases, never reaching into `QueryEngine` or `ɵGYRO_CHANNEL_INTERCEPTOR`.
- [ ] Type inference for `defineChannel`, `provideGyro({ channels })`, `setQueryData` (zero-arg and parameterized, value and updater), and `GyroTestingController.channel(def)` is proven with `expectTypeOf`.
- [ ] Playwright e2e specs drive the demo's visible simulation controls against MSW's browser worker to prove real `EventSource` SSE single update, SSE 10x burst coalescing into at most 1 GET refetch, SSE drop with missed server mutation followed by automatic `EventSource` reconnect catch-up, and real `WebSocket` direct `setQueryData` push updating header counts, task list, and task detail with 0 extra GET requests.
- [ ] `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm size` (`ng-gyro` <= `5 kB` gzip, `ng-gyro/testing` <= `10 kB` gzip), and `pnpm e2e` all pass with zero regressions.
