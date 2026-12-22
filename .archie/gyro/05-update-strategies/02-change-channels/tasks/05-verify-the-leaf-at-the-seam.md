# 05 — Verify the leaf at the seam

**Epic:** 5.2
**Status:** done
**Label:** ready-for-agent
**Blocked by:** #1, #2, #3, #4
**Integration:** this Task
**Builds:** Seam 1 (`ng-gyro` and `ng-gyro/testing` public APIs in Vitest via `TestBed` host-component specs, fake timers, SSR `PLATFORM_ID`, `expectTypeOf`, and `pnpm size`) and Seam 2 (Playwright e2e against the demo app with MSW browser worker proving real `EventSource` and `WebSocket` transports)

**Demoable outcome:** All 17 User Stories of `gyro.5.2` are proven end to end across Seam 1 (Vitest `TestBed` + `ng-gyro/testing` + `expectTypeOf` + `pnpm size`) and Seam 2 (Playwright e2e against the demo app with real browser SSE and WebSocket over MSW), with every workspace quality gate green.

- [x] End-to-end `TestBed` host-component Vitest specs prove `setQueryData` (on `injectGyro()` and channel `ctx`), `defineChannel` (direct and Setup Factory), `provideGyro({ channels })` (zero, one, or multiple channels), subscriber-gated connect/persist/reset/destroy/reconnect lifecycle, SSR no-op, fixed-window `coalesceMs` (default `50` ms, custom, `0` immediate, 10x burst collapse, bounded latency, Trailing Refetch), `reconnect()` (`reconnectTags` and omitted = all cached entries with idle marked `stale` and zero background fetches), and `provideGyroTesting` + `GyroTestingController.channel(def)` strict interception and error cases, never reaching into `QueryEngine` or `ɵGYRO_CHANNEL_INTERCEPTOR`.
- [x] Type inference for `defineChannel`, `provideGyro({ channels })`, `setQueryData` (zero-arg and parameterized, value and updater), and `GyroTestingController.channel(def)` is proven with `expectTypeOf`.
- [x] Playwright e2e specs drive the demo's visible simulation controls against MSW's browser worker to prove real `EventSource` SSE single update, SSE 10x burst coalescing into at most 1 GET refetch, SSE drop with missed server mutation followed by automatic `EventSource` reconnect catch-up, and real `WebSocket` direct `setQueryData` push updating header counts, task list, and task detail with 0 extra GET requests.
- [x] `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm size` (`ng-gyro` <= `5 kB` gzip, `ng-gyro/testing` <= `10 kB` gzip), and `pnpm e2e` all pass with zero regressions.

## Proof

_Built on:_ d32b617108c26e7ad1afae92650cee10fb8cc28a

- End-to-end Seam 1 `TestBed` host-component Vitest specs at the public `ng-gyro` and `ng-gyro/testing` APIs (zero `QueryEngine` or `ɵGYRO_CHANNEL_INTERCEPTOR` imports) — test: `projects/ng-gyro/src/public-api.spec.ts` › `setQueryData and Change Channels at the public API > proves injectGyro().setQueryData inference, cold seeding + LRU, undefined no-op, schema bypass, in-flight superseding, and poll timer reset`, `proves defineChannel (direct & Setup Factory), provideGyro({ channels }), subscriber-gated lifecycle, reset, destroy, and SSR no-op`, `proves fixed-window coalesceMs (default 50ms, custom, 0 immediate, 10x burst, bounded latency, Trailing Refetch), immediate ctx.setQueryData, and reconnect()`, and `projects/ng-gyro/testing/src/public-api.spec.ts` › `change channels and setQueryData with provideGyroTesting and GyroTestingController > intercepts channels strictly, proves expectTypeOf inference, live connected transitions, and error cases`, passing
- Type inference (`expectTypeOf` + `@ts-expect-error`) for `defineChannel`, `provideGyro({ channels })`, `setQueryData`, and `GyroTestingController.channel(def)` — test: `projects/ng-gyro/src/public-api.spec.ts` › `setQueryData and Change Channels at the public API` (all 3 specs) and `projects/ng-gyro/testing/src/public-api.spec.ts` › `change channels and setQueryData with provideGyroTesting and GyroTestingController > intercepts channels strictly, proves expectTypeOf inference, live connected transitions, and error cases`, passing (`pnpm typecheck` green)
- Seam 2 Playwright e2e specs proving real browser `EventSource` SSE (single update, 10x burst coalescing into <=1 GET refetch, drop + automatic reconnect catch-up) and real browser `WebSocket` `setQueryData` push (0 extra GETs) — test: `e2e/realtime.spec.ts` › `SSE single update triggers a live refetch and updates header counts, detail, and list views`, `SSE 10x burst coalesces into at most one GET refetch per active query and settles on the latest state`, `SSE drop with missed server mutation catches up via automatic EventSource reconnect`, `WebSocket push updates header counts, detail, and list views via setQueryData with zero extra GET requests`, passing
- All workspace quality gates green — gates: `pnpm lint`, `pnpm typecheck`, `pnpm test` (328/328 passed), `pnpm build`, `pnpm size` (`ng-gyro`: 4.81 kB / 5 kB gzip; `ng-gyro/testing`: 4.59 kB / 10 kB gzip), `pnpm e2e` (9/9 Playwright Chromium tests passed)
