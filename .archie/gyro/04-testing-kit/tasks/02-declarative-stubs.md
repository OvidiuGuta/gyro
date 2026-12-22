# 02 — Declarative stubs for the component harness

**Epic:** 4
**Status:** done
**Label:** ready-for-agent
**Blocked by:** #1
**Integration:** deferred to #5
**Builds:** `stub(def, valueOrHandler)`, `stubError(def, error)`, `GyroStub`, `provideGyroTesting(...stubs)`, and runtime `GyroTestingController.stub`, `stubError`, and `clearStub` on `ng-gyro/testing`

**Demoable outcome:** A `TestBed` component test can supply declarative static values, fake handler functions, or error responses by definition reference in `provideGyroTesting(...stubs)` and override or clear them at runtime on `GyroTestingController` without manually flushing every call.

- [x] `provideGyroTesting(...stubs)` accepts initial `stub(def, valueOrHandler)` and `stubError(def, error)` entries for Query, Mutation, and Action Definitions and serves them automatically whenever matching calls execute.
- [x] `stub(def, valueOrHandler)` accepts either a static `TData` value or a fake handler function `(args, ctx) => TData | Promise<TData>` (with zero-arg overloads omitting `args`), with full TypeScript inference of `TArgs` and `TData` from `def`.
- [x] `stubError(def, error)` rejects matching calls with the provided error value (or the error returned by a function `(args, ctx) => unknown`).
- [x] Declaratively stubbed calls resolve or reject through `QueryEngine` without queuing as unmatched pending calls in `GyroTestingController`, while still bypassing Standard Schema validation and still triggering real `invalidates` tag refetches on mutation success.
- [x] `controller.stub(def, valueOrHandler)` and `controller.stubError(def, error)` add or replace stubs at runtime so subsequent fetches (such as post-mutation refetches) return updated values or errors.
- [x] `controller.clearStub(def)` removes a declarative stub so subsequent calls to `def` are captured as pending calls for imperative `expectOne` / `match` control.

## Proof

_Built on:_ b98c4356244ff2ba73f529822cd0c5fc340f360b

- `provideGyroTesting(...stubs)` accepts initial `stub(def, valueOrHandler)` and `stubError(def, error)` entries for Query, Mutation, and Action Definitions and serves them automatically — test: `projects/ng-gyro/testing/src/lib/testing-controller.spec.ts` › `provideGyroTesting & GyroTestingController > declarative stubs > serves initial stub() and stubError() entries from provideGyroTesting() across queries, mutations, and actions`, passing
- `stub(def, valueOrHandler)` accepts either a static `TData` value or a fake handler function (with zero-arg overloads omitting `args`) and infers `TArgs` and `TData` from `def` — test: `projects/ng-gyro/testing/src/lib/testing-controller.spec.ts` › `provideGyroTesting & GyroTestingController > declarative stubs > infers TArgs and TData in stub() for static values, sync/async handlers, and zero-arg overloads`, passing
- `stubError(def, error)` rejects matching calls with the provided error value or error factory function — test: `projects/ng-gyro/testing/src/lib/testing-controller.spec.ts` › `provideGyroTesting & GyroTestingController > declarative stubs > supports error factory functions in stubError() with inferred args and ctx`, passing
- Declaratively stubbed calls resolve/reject without queuing as pending, bypass Standard Schema validation, and trigger real `invalidates` tag refetches on mutation success — test: `projects/ng-gyro/testing/src/lib/testing-controller.spec.ts` › `provideGyroTesting & GyroTestingController > declarative stubs > bypasses Standard Schema validation and triggers real invalidates tag refetches for stubbed calls`, passing
- `controller.stub` and `controller.stubError` add or replace stubs at runtime — test: `projects/ng-gyro/testing/src/lib/testing-controller.spec.ts` › `provideGyroTesting & GyroTestingController > declarative stubs > adds and replaces stubs at runtime via controller.stub() and controller.stubError()`, passing
- `controller.clearStub` removes a declarative stub so subsequent calls are captured as pending — test: `projects/ng-gyro/testing/src/lib/testing-controller.spec.ts` › `provideGyroTesting & GyroTestingController > declarative stubs > removes a declarative stub via controller.clearStub() so subsequent calls are captured as pending`, passing
