# 04 — Verify the leaf at the seam

**Epic:** 5.1
**Status:** done
**Label:** ready-for-agent
**Blocked by:** #1, #2, #3
**Integration:** this Task
**Builds:** Seam 1 — `ng-gyro` and `ng-gyro/testing` public APIs in Vitest (`TestBed` host components with fake timers, `DOCUMENT` visibility events, `expectTypeOf`, SSR `PLATFORM_ID`, and `pnpm size`)

**Demoable outcome:** All 18 User Stories of `gyro.5.1` are proven end to end through the public `ng-gyro` and `ng-gyro/testing` APIs in Vitest, with lint, typecheck, unit tests, build, and the 4 kB gzip size budget passing.

- [x] End-to-end `TestBed` host-component specs prove `defineQuery` default `pollIntervalMs`, zero-arg and parameterized `injectQuery` static and reactive overrides, `false` opt-out, `undefined` inheritance, `<= 0` / non-finite disablement, multi-subscriber shortest-interval winning and live recalculation, fixed-delay reset on mutation invalidation and manual `invalidate()`, warm-entry join and interval shortening, non-trailing in-flight coalescing, error recovery on handler and `SchemaValidationError` failures, immediate teardown at zero subscribers and `injectGyro().reset()`, hidden-tab pause and visible-tab resume (both overdue and not-overdue), SSR no-op, and `provideGyroTesting` + `GyroTestingController` compatibility under Vitest fake timers.
- [x] Type inference for `defineQuery`, `injectQuery` overloads, and `QueryOptions` is proven with `expectTypeOf`.
- [x] `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, and `pnpm size` (core `ng-gyro` within 4 kB gzip) all pass with zero regressions.

## Proof

_Built on:_ 2b09c9bbe1c4f80212b1fe4cc8d3184bdc1cd7e1

- End-to-end `TestBed` host-component specs prove all 18 User Stories including `ng-gyro/testing` compatibility under Vitest fake timers — test: `projects/ng-gyro/src/lib/polling.spec.ts` (all 3 suites: `defineQuery polling and core fixed-delay lifecycle`, `injectQuery polling overrides, reactive intervals, and shortest-interval sharing`, `hidden-tab pause and visible-tab catch-up`) & `projects/ng-gyro/testing/src/public-api.spec.ts` › `polling with provideGyroTesting and GyroTestingController under fake timers > drives polled queries deterministically with expectOne/flush, error recovery, reactive pollIntervalMs, and reset under fake timers` & `drives polled queries with declarative stub() and pauses/resumes across visibility transitions under fake timers`, passing
- Type inference for `defineQuery`, `injectQuery` overloads, and `QueryOptions` proven with `expectTypeOf` — test: `projects/ng-gyro/src/lib/polling.spec.ts` › `injectQuery polling overrides, reactive intervals, and shortest-interval sharing > exports QueryOptions and infers types for defineQuery, zero-arg, zero-arg with SKIP, and parameterized injectQuery calls with options`, passing
- `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, and `pnpm size` all pass with zero regressions — diff: `projects/ng-gyro/src/lib/polling.spec.ts` & `projects/ng-gyro/testing/src/public-api.spec.ts`, all 5 gates green (`ng-gyro` 234/234, `demo` 28/28, `ng-gyro` 3.81 kB / 4 kB gzip) · not driven: library-only leaf with no UI surface
