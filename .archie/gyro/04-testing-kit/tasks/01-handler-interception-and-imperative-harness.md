# 01 — Handler interception seam & imperative component harness

**Epic:** 4
**Status:** todo
**Label:** ready-for-agent
**Blocked by:** None — can start immediately
**Integration:** deferred to #5
**Builds:** `ɵGYRO_HANDLER_INTERCEPTOR` and `ɵGyroHandlerInterceptor` on `ng-gyro` (optionally injected by `QueryEngine`), plus `provideGyroTesting()`, `GyroTestingController` (`expectOne`, `match`, `expectNone`, `verify`), `TestCall<TArgs, TData>`, and `MatchPredicate<TArgs>` on `ng-gyro/testing` (replacing `NG_GYRO_TESTING`)

**Demoable outcome:** A `TestBed` component test can enable `provideGyroTesting()`, mount a component using `injectQuery`, `injectMutation`, and `injectAction`, and deterministically intercept, match, flush, fail, abort-observe, and verify pending calls by definition reference over the real `QueryEngine` without running real Handlers or hitting the network.

- [ ] Enabling `provideGyroTesting()` in `TestBed` intercepts every `injectQuery`, `injectMutation`, and `injectAction` execution so real Handlers never run and no network requests occur.
- [ ] Unstubbed definitions are captured as pending calls by default rather than falling through to their real Handlers.
- [ ] `GyroTestingController` matches and drains pending calls by definition reference via `expectOne(def, match?)` and `match(def, match?)`, supporting no matcher, canonical JSON value equality on args, and a predicate `(args) => boolean`, with `TArgs` and `TData` inferred from the definition (including zero-arg definitions).
- [ ] `expectOne` throws when zero or more than one pending call matches; `expectNone` throws when any pending call matches; `verify()` throws when any unmatched pending call remains.
- [ ] `TestCall` exposes `args`, `signal`, `aborted`, and synchronous `flush(data)` / `error(err)` methods, throwing if settled more than once, and allows overlapping calls to be flushed or failed in any order.
- [ ] `QueryEngine` still runs each definition's Setup Factory (evaluating real `tags` and `invalidates`), so caching, deduplication, `SKIP`, `ref.invalidate()`, `injectGyro().invalidate()`, `injectGyro().reset()`, and mutation-driven tag Invalidation all behave identically to production.
- [ ] Mocked responses flushed through `TestCall` bypass Standard Schema validation, accepting typed `TData` domain outputs directly.
- [ ] In-flight intercepted calls observe aborts (such as when `injectGyro().reset()` runs) through `TestCall.signal` and `TestCall.aborted`.
- [ ] Each `TestBed` test receives an isolated `GyroTestingController` and `QueryEngine` with no cross-test state leakage.
- [ ] The placeholder `NG_GYRO_TESTING` export is removed from `ng-gyro/testing`, and both `ng-gyro` and `ng-gyro/testing` stay free of RxJS and zone.js and within their size budgets.
