# 02 — Declarative stubs for the component harness

**Epic:** 4
**Status:** todo
**Label:** ready-for-agent
**Blocked by:** #1
**Integration:** deferred to #5
**Builds:** `stub(def, valueOrHandler)`, `stubError(def, error)`, `GyroStub`, `provideGyroTesting(...stubs)`, and runtime `GyroTestingController.stub`, `stubError`, and `clearStub` on `ng-gyro/testing`

**Demoable outcome:** A `TestBed` component test can supply declarative static values, fake handler functions, or error responses by definition reference in `provideGyroTesting(...stubs)` and override or clear them at runtime on `GyroTestingController` without manually flushing every call.

- [ ] `provideGyroTesting(...stubs)` accepts initial `stub(def, valueOrHandler)` and `stubError(def, error)` entries for Query, Mutation, and Action Definitions and serves them automatically whenever matching calls execute.
- [ ] `stub(def, valueOrHandler)` accepts either a static `TData` value or a fake handler function `(args, ctx) => TData | Promise<TData>` (with zero-arg overloads omitting `args`), with full TypeScript inference of `TArgs` and `TData` from `def`.
- [ ] `stubError(def, error)` rejects matching calls with the provided error value (or the error returned by a function `(args, ctx) => unknown`).
- [ ] Declaratively stubbed calls resolve or reject through `QueryEngine` without queuing as unmatched pending calls in `GyroTestingController`, while still bypassing Standard Schema validation and still triggering real `invalidates` tag refetches on mutation success.
- [ ] `controller.stub(def, valueOrHandler)` and `controller.stubError(def, error)` add or replace stubs at runtime so subsequent fetches (such as post-mutation refetches) return updated values or errors.
- [ ] `controller.clearStub(def)` removes a declarative stub so subsequent calls to `def` are captured as pending calls for imperative `expectOne` / `match` control.
