# 04 — Verify the leaf at the seam

**Epic:** 5.1
**Status:** todo
**Label:** ready-for-agent
**Blocked by:** #1, #2, #3
**Integration:** this Task
**Builds:** Seam 1 — `ng-gyro` and `ng-gyro/testing` public APIs in Vitest (`TestBed` host components with fake timers, `DOCUMENT` visibility events, `expectTypeOf`, SSR `PLATFORM_ID`, and `pnpm size`)

**Demoable outcome:** All 18 User Stories of `gyro.5.1` are proven end to end through the public `ng-gyro` and `ng-gyro/testing` APIs in Vitest, with lint, typecheck, unit tests, build, and the 4 kB gzip size budget passing.

- [ ] End-to-end `TestBed` host-component specs prove `defineQuery` default `pollIntervalMs`, zero-arg and parameterized `injectQuery` static and reactive overrides, `false` opt-out, `undefined` inheritance, `<= 0` / non-finite disablement, multi-subscriber shortest-interval winning and live recalculation, fixed-delay reset on mutation invalidation and manual `invalidate()`, warm-entry join and interval shortening, non-trailing in-flight coalescing, error recovery on handler and `SchemaValidationError` failures, immediate teardown at zero subscribers and `injectGyro().reset()`, hidden-tab pause and visible-tab resume (both overdue and not-overdue), SSR no-op, and `provideGyroTesting` + `GyroTestingController` compatibility under Vitest fake timers.
- [ ] Type inference for `defineQuery`, `injectQuery` overloads, and `QueryOptions` is proven with `expectTypeOf`.
- [ ] `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, and `pnpm size` (core `ng-gyro` within 4 kB gzip) all pass with zero regressions.
