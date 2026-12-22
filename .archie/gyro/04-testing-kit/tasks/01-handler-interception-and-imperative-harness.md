# 01 — Handler interception seam & imperative component harness

**Epic:** 4
**Status:** done
**Label:** ready-for-agent
**Blocked by:** None — can start immediately
**Integration:** deferred to #5
**Builds:** `ɵGYRO_HANDLER_INTERCEPTOR` and `ɵGyroHandlerInterceptor` on `ng-gyro` (optionally injected by `QueryEngine`), plus `provideGyroTesting()`, `GyroTestingController` (`expectOne`, `match`, `expectNone`, `verify`), `TestCall<TArgs, TData>`, and `MatchPredicate<TArgs>` on `ng-gyro/testing` (replacing `NG_GYRO_TESTING`)

**Demoable outcome:** A `TestBed` component test can enable `provideGyroTesting()`, mount a component using `injectQuery`, `injectMutation`, and `injectAction`, and deterministically intercept, match, flush, fail, abort-observe, and verify pending calls by definition reference over the real `QueryEngine` without running real Handlers or hitting the network.

- [x] Enabling `provideGyroTesting()` in `TestBed` intercepts every `injectQuery`, `injectMutation`, and `injectAction` execution so real Handlers never run and no network requests occur.
- [x] Unstubbed definitions are captured as pending calls by default rather than falling through to their real Handlers.
- [x] `GyroTestingController` matches and drains pending calls by definition reference via `expectOne(def, match?)` and `match(def, match?)`, supporting no matcher, canonical JSON value equality on args, and a predicate `(args) => boolean`, with `TArgs` and `TData` inferred from the definition (including zero-arg definitions).
- [x] `expectOne` throws when zero or more than one pending call matches; `expectNone` throws when any pending call matches; `verify()` throws when any unmatched pending call remains.
- [x] `TestCall` exposes `args`, `signal`, `aborted`, and synchronous `flush(data)` / `error(err)` methods, throwing if settled more than once, and allows overlapping calls to be flushed or failed in any order.
- [x] `QueryEngine` still runs each definition's Setup Factory (evaluating real `tags` and `invalidates`), so caching, deduplication, `SKIP`, `ref.invalidate()`, `injectGyro().invalidate()`, `injectGyro().reset()`, and mutation-driven tag Invalidation all behave identically to production.
- [x] Mocked responses flushed through `TestCall` bypass Standard Schema validation, accepting typed `TData` domain outputs directly.
- [x] In-flight intercepted calls observe aborts (such as when `injectGyro().reset()` runs) through `TestCall.signal` and `TestCall.aborted`.
- [x] Each `TestBed` test receives an isolated `GyroTestingController` and `QueryEngine` with no cross-test state leakage.
- [x] The placeholder `NG_GYRO_TESTING` export is removed from `ng-gyro/testing`, and both `ng-gyro` and `ng-gyro/testing` stay free of RxJS and zone.js and within their size budgets.

## Proof

_Built on:_ 42bc4e89f20f53cef53ca9f05a899ad5920ca3b8

- Enabling `provideGyroTesting()` intercepts every `injectQuery`, `injectMutation`, and `injectAction` execution so real Handlers never run and no network requests occur — test: `projects/ng-gyro/testing/src/lib/testing-controller.spec.ts` › `provideGyroTesting & GyroTestingController > intercepts injectQuery, injectMutation, and injectAction without running real handlers`, passing
- Unstubbed definitions are captured as pending calls by default rather than falling through to their real Handlers — test: `projects/ng-gyro/testing/src/lib/testing-controller.spec.ts` › `provideGyroTesting & GyroTestingController > captures unstubbed definitions as pending calls by default without falling through to real handlers`, passing
- `GyroTestingController` matches and drains pending calls by definition reference via `expectOne(def, match?)` and `match(def, match?)`, supporting no matcher, canonical JSON value equality on args, and a predicate `(args) => boolean`, with `TArgs` and `TData` inferred from the definition — test: `projects/ng-gyro/testing/src/lib/testing-controller.spec.ts` › `provideGyroTesting & GyroTestingController > matches and drains pending calls by definition reference with no matcher, canonical JSON args equality, and predicate, inferring TArgs and TData`, passing
- `expectOne` throws on zero or >1 matches; `expectNone` throws on any match; `verify()` throws when any unmatched pending call remains — test: `projects/ng-gyro/testing/src/lib/testing-controller.spec.ts` › `provideGyroTesting & GyroTestingController > throws from expectOne on zero or multiple matches, from expectNone on any match, and from verify when unmatched calls remain`, passing
- `TestCall` exposes `args`, `signal`, `aborted`, synchronous `flush(data)` / `error(err)`, throws if settled more than once, and allows overlapping calls to be flushed or failed in any order — test: `projects/ng-gyro/testing/src/lib/testing-controller.spec.ts` › `provideGyroTesting & GyroTestingController > flushes and fails overlapping calls in any order and throws if a TestCall is settled twice` and `projects/ng-gyro/testing/src/lib/test-call.spec.ts` › `TestCall > exposes args, signal, and live aborted state`, passing
- `QueryEngine` still runs each definition's Setup Factory, preserving caching, deduplication, `SKIP`, `ref.invalidate()`, `injectGyro().invalidate()`, `injectGyro().reset()`, and mutation-driven tag Invalidation — test: `projects/ng-gyro/testing/src/lib/testing-controller.spec.ts` › `provideGyroTesting & GyroTestingController > runs Setup Factories and preserves real QueryEngine caching, deduplication, SKIP, invalidation, and reset`, passing
- Mocked responses flushed through `TestCall` bypass Standard Schema validation, accepting typed `TData` domain outputs directly — test: `projects/ng-gyro/testing/src/lib/testing-controller.spec.ts` › `provideGyroTesting & GyroTestingController > bypasses Standard Schema validation when flushing typed TData outputs`, passing
- In-flight intercepted calls observe aborts through `TestCall.signal` and `TestCall.aborted` — test: `projects/ng-gyro/testing/src/lib/testing-controller.spec.ts` › `provideGyroTesting & GyroTestingController > propagates aborts from injectGyro().reset() to in-flight TestCall.signal and TestCall.aborted`, passing
- Each `TestBed` test receives an isolated `GyroTestingController` and `QueryEngine` with no cross-test state leakage — test: `projects/ng-gyro/testing/src/lib/testing-controller.spec.ts` › `provideGyroTesting & GyroTestingController > per-TestBed isolation > starts the next TestBed with an empty controller and empty QueryEngine cache`, passing
- Placeholder `NG_GYRO_TESTING` removed, free of RxJS/zone.js, within size budgets — test: `projects/ng-gyro/testing/src/public-api.spec.ts` › `ng-gyro/testing entry point > exports the testing harness API and removes the NG_GYRO_TESTING placeholder`, passing (`pnpm lint`, `pnpm size`: `ng-gyro` 3.16 kB / 4 kB, `ng-gyro/testing` 2.42 kB / 10 kB)
