# 03 — Direct definition test helper

**Epic:** 4
**Status:** done
**Label:** ready-for-agent
**Blocked by:** #1
**Integration:** deferred to #5
**Builds:** `testDefinition(def)` and exported types `QueryTestHandle`, `MutationTestHandle`, `ActionTestHandle`, and `DefinitionRunOptions` on `ng-gyro/testing`

**Demoable outcome:** A definition unit test can call `testDefinition(def)` in `TestBed` without touching internal `.setup`, invoke the definition's real Handler with `Subscribable` bridging, Standard Schema validation, and optional `AbortSignal`, and assert its resolved `tags` or `invalidates`.

- [x] `testDefinition(def)` executes `def`'s Setup Factory inside `TestBed.runInInjectionContext` so definitions injecting `HttpClient` or other Angular services work naturally with `HttpTestingController` or mocked providers.
- [x] For a Query Definition, `testDefinition(def)` returns a typed `QueryTestHandle` exposing `run` and `tags` (with zero-arg overloads omitting `args`).
- [x] For a Mutation Definition, `testDefinition(def)` returns a typed `MutationTestHandle` exposing `run` and `invalidates` (with zero-arg overloads omitting `args`).
- [x] For an Action Definition, `testDefinition(def)` returns a typed `ActionTestHandle` exposing `run` (with zero-arg overloads omitting `args`) and neither `tags` nor `invalidates`.
- [x] Calling `run` invokes the definition's real Handler cache-free (never touching `QueryEngine`), bridges `Subscribable` return values with unsubscription when the optional `signal` aborts, and defaults to a fresh `AbortSignal` when `options.signal` is omitted.
- [x] Calling `run` executes the definition's real Standard Schema validation, resolving with the validated output type on success and rejecting with `SchemaValidationError` on failure.

## Proof

_Built on:_ 7ecea48fc2963b3a57065f559f3735c91e92ebec

- `testDefinition(def)` executes `def`'s Setup Factory inside `TestBed.runInInjectionContext` with mocked services and `HttpClient`/`HttpTestingController` — test: `projects/ng-gyro/testing/src/lib/test-definition.spec.ts` › `testDefinition > TestBed injection context > executes the setup factory inside TestBed.runInInjectionContext with mocked services` and `works naturally with HttpClient and HttpTestingController`, passing
- For a Query Definition, `testDefinition(def)` returns a typed `QueryTestHandle` exposing `run` and `tags` (with zero-arg overloads omitting `args`) — test: `projects/ng-gyro/testing/src/lib/test-definition.spec.ts` › `testDefinition > QueryDefinition -> QueryTestHandle > returns a typed QueryTestHandle with run and tags for typed-arg queries` and `omits args for zero-arg queries on run and tags`, passing
- For a Mutation Definition, `testDefinition(def)` returns a typed `MutationTestHandle` exposing `run` and `invalidates` (with zero-arg overloads omitting `args`) — test: `projects/ng-gyro/testing/src/lib/test-definition.spec.ts` › `testDefinition > MutationDefinition -> MutationTestHandle > returns a typed MutationTestHandle with run and invalidates for typed-arg mutations` and `omits args for zero-arg mutations on run and invalidates`, passing
- For an Action Definition, `testDefinition(def)` returns a typed `ActionTestHandle` exposing `run` (with zero-arg overloads omitting `args`) and neither `tags` nor `invalidates` — test: `projects/ng-gyro/testing/src/lib/test-definition.spec.ts` › `testDefinition > ActionDefinition -> ActionTestHandle > returns a typed ActionTestHandle with run and neither tags nor invalidates` and `omits args for zero-arg actions on run`, passing
- Calling `run` invokes the real Handler cache-free, bridges `Subscribable` with unsubscription on abort, and defaults to a fresh `AbortSignal` when omitted — test: `projects/ng-gyro/testing/src/lib/test-definition.spec.ts` › `testDefinition > cache-free execution, Subscribable bridging, and AbortSignal > runs the real handler cache-free on every call even when provideGyroTesting is configured`, `supplies a fresh non-aborted AbortSignal when options.signal is omitted`, and `bridges Subscribable return values and unsubscribes when the supplied signal aborts`, passing
- Calling `run` executes real Standard Schema validation, resolving with the validated output type on success and rejecting with `SchemaValidationError` on failure — test: `projects/ng-gyro/testing/src/lib/test-definition.spec.ts` › `testDefinition > Standard Schema validation > resolves with the validated and transformed schema output on success` and `rejects with SchemaValidationError when the handler result fails schema validation`, passing
