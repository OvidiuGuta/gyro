# 03 — Direct definition test helper

**Epic:** 4
**Status:** todo
**Label:** ready-for-agent
**Blocked by:** #1
**Integration:** deferred to #5
**Builds:** `testDefinition(def)` and exported types `QueryTestHandle`, `MutationTestHandle`, `ActionTestHandle`, and `DefinitionRunOptions` on `ng-gyro/testing`

**Demoable outcome:** A definition unit test can call `testDefinition(def)` in `TestBed` without touching internal `.setup`, invoke the definition's real Handler with `Subscribable` bridging, Standard Schema validation, and optional `AbortSignal`, and assert its resolved `tags` or `invalidates`.

- [ ] `testDefinition(def)` executes `def`'s Setup Factory inside `TestBed.runInInjectionContext` so definitions injecting `HttpClient` or other Angular services work naturally with `HttpTestingController` or mocked providers.
- [ ] For a Query Definition, `testDefinition(def)` returns a typed `QueryTestHandle` exposing `run` and `tags` (with zero-arg overloads omitting `args`).
- [ ] For a Mutation Definition, `testDefinition(def)` returns a typed `MutationTestHandle` exposing `run` and `invalidates` (with zero-arg overloads omitting `args`).
- [ ] For an Action Definition, `testDefinition(def)` returns a typed `ActionTestHandle` exposing `run` (with zero-arg overloads omitting `args`) and neither `tags` nor `invalidates`.
- [ ] Calling `run` invokes the definition's real Handler cache-free (never touching `QueryEngine`), bridges `Subscribable` return values with unsubscription when the optional `signal` aborts, and defaults to a fresh `AbortSignal` when `options.signal` is omitted.
- [ ] Calling `run` executes the definition's real Standard Schema validation, resolving with the validated output type on success and rejecting with `SchemaValidationError` on failure.
