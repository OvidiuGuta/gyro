# Spec: Testing kit

**Epic:** 4

## Problem Statement

Testing Angular components that consume `ng-gyro` through `injectQuery`, `injectMutation`, and `injectAction` currently requires wiring up a mock HTTP layer or MSW even for isolated component unit tests, making it awkward to drive deterministic loading, error, refetch, and race states by definition reference. Meanwhile, unit-testing a Query Definition, Mutation Definition, or Action Definition directly requires reaching into its internal `.setup` property and manually constructing `{ signal }` contexts.

## Solution

`ng-gyro/testing` ships two focused, fully inferred testing surfaces:

1. **A component testing harness** addressed by definition reference (`defineQuery`, `defineMutation`, `defineAction`). It runs the real `QueryEngine` and intercepts execution at the Handler boundary so caching, deduplication, `SKIP`, `injectGyro().reset()`, and tag-based Invalidation work identically to production while no real Handler or network request ever executes. Tests can register declarative stubs or fake handlers for concise happy paths and use imperative pending/flush/error/verify controls to drive loading, error, refetch, and race states. Unstubbed definitions are captured as pending calls by default (strict isolation), Setup Factories still execute so real `tags` and `invalidates` are evaluated, and mocked responses bypass Standard Schema validation because tests provide typed output values (`TData`).
2. **A direct, cache-free definition test helper** for unit-testing a Query Definition, Mutation Definition, or Action Definition in `TestBed` without touching internal `.setup`. It runs the definition's Setup Factory in the active injection context, invokes the Handler with real `Subscribable` bridging, Standard Schema validation, and optional `AbortSignal`, and exposes the definition's resolved `tags` or `invalidates`.

## User Stories

1. As a component test author, I want to enable the `ng-gyro/testing` component harness in `TestBed` providers, so that every `injectQuery`, `injectMutation`, and `injectAction` call in my component under test is intercepted without hitting real Handlers or the network.
2. As a component test author, I want to address mocked queries, mutations, and actions by their exported definition reference (`tasks.list`, `tasks.byId`, `tasks.update`), so that tests are refactor-safe and never rely on string keys or URLs.
3. As a component test author, I want full TypeScript inference of `TArgs` and `TData` from the definition reference when stubbing, matching, or flushing responses, so that I write no manual generics and get compile-time errors when a definition's contract changes.
4. As a component test author, I want to support both zero-arg definitions and typed-arg definitions cleanly in stubs, matchers, and imperative controls, so that parameterless queries, mutations, and actions require no dummy arguments.
5. As a component test author, I want to register declarative stubs (static values, fake handler functions, or errors) for definitions in `TestBed` setup or on the harness, so that happy-path component tests render loaded data concisely.
6. As a component test author, I want declarative stubs to be overridable or replaceable during a test, so that a test can simulate a query returning updated data on refetch after a mutation.
7. As a component test author, I want unstubbed definitions to be captured as pending calls by default rather than falling through to real Handlers, so that unit tests stay strictly isolated and never fire accidental network requests.
8. As a component test author, I want to match pending calls imperatively by definition reference (and optionally by args or a predicate), so that I can assert which definitions were called and with what arguments.
9. As a component test author, I want to hold a pending query, mutation, or action call open until I explicitly flush a value or fail it with an error, so that I can deterministically test `isLoading`, `isFetching`, `isPending`, `status`, and error UI states.
10. As a component test author, I want to flush or fail overlapping in-flight calls in any order, so that I can deterministically test out-of-order responses, Trailing Refetches, and abort handling.
11. As a component test author, I want to assert that no unexpected or unmatched pending calls remain at the end of a test (verification), so that unintended queries, mutations, or actions fail the test loudly.
12. As a component test author, I want the component harness to run the real `QueryEngine`, so that cache sharing across components, request deduplication, `SKIP`, `ref.invalidate()`, `injectGyro().invalidate()`, and `injectGyro().reset()` behave identically to production.
13. As a component test author, I want a definition's Setup Factory to still run in the component harness, so that real `tags` and `invalidates` resolvers execute and a flushed mutation automatically triggers refetches on matching subscribed queries.
14. As a component test author, I want mocked responses flushed or stubbed in the component harness to bypass Standard Schema validation, so that tests pass typed `TData` domain values directly (including for schemas that transform wire shapes) without schema failures.
15. As a component test author, I want each `TestBed` test to get an isolated harness and `QueryEngine` instance, so that stubs, pending calls, and cached entries never leak between tests.
16. As a component test author, I want in-flight intercepted calls to observe abort signals (for example when `injectGyro().reset()` runs), so that cancellation behavior can be verified in component tests.
17. As a definition test author, I want a direct, cache-free test helper in `ng-gyro/testing` that runs a Query Definition, Mutation Definition, or Action Definition inside `TestBed` without touching internal `.setup`, so that unit tests of definitions depend only on public API.
18. As a definition test author, I want the definition test helper to run the definition's real Setup Factory in the active `TestBed` injection context, so that definitions injecting `HttpClient` or other Angular services work naturally with `HttpTestingController` or mocked providers.
19. As a definition test author, I want the definition test helper to invoke the definition's real Handler with real `Subscribable` bridging and optional `AbortSignal` control, so that I can test HTTP calls, Observable unsubscription on abort, and async rejections directly.
20. As a definition test author, I want the definition test helper to run the definition's real Standard Schema validation, so that invalid responses reject with `SchemaValidationError` and valid responses resolve with the schema's typed output.
21. As a definition test author, I want the definition test helper to expose typed evaluation of a Query Definition's `tags(args)` and a Mutation Definition's `invalidates(args, result)`, so that I can unit-test tag scoping and invalidation rules directly.
22. As a library author, I want `ng-gyro/testing` to replace its placeholder export, stay free of RxJS and zone.js, and stay within the `ng-gyro/testing` 10 kB gzip size budget while keeping the core `ng-gyro` entry point within its 4 kB gzip size budget.
23. As a library author, I want the demo's definition tests and component tests to dogfood `ng-gyro/testing`, proving both the component harness and the definition test helper against real Angular components and `HttpClient`-backed definitions.

## Implementation Decisions

- **Data:** Nothing persists; all state lives in memory, per root injector (`TestBed`), inside `GyroTestingController` (a map of declarative stubs keyed by definition object reference, plus an ordered queue of pending intercepted calls) and the real `QueryEngine`.
- **Contract:**
  - Primary `ng-gyro` entry point (internal cross-entry-point seam):
    - `ɵGYRO_HANDLER_INTERCEPTOR`: an `InjectionToken<ɵGyroHandlerInterceptor>` (Angular-convention private export), optionally injected by `QueryEngine`.
    - `ɵGyroHandlerInterceptor`: `{ execute(def: object, args: unknown, ctx: { readonly signal: AbortSignal }): Promise<unknown> }`. When provided, `QueryEngine` still runs `def.setup()` (evaluating real `tags` and `invalidates`), but invokes `interceptor.execute(def, args, ctx)` in place of the resolved handler (so real Handlers never run and `wrapHandler` / Standard Schema validation is bypassed).
  - Secondary `ng-gyro/testing` entry point (replacing the `NG_GYRO_TESTING` placeholder):
    - `provideGyroTesting(...stubs: readonly GyroStub[]): EnvironmentProviders` — provides `GyroTestingController` and binds it to `ɵGYRO_HANDLER_INTERCEPTOR` for the root injector, pre-registering any initial stubs.
    - `stub(def, valueOrHandler)` — creates a `GyroStub` for a `QueryDefinition<TArgs, TData>`, `MutationDefinition<TArgs, TData>`, or `ActionDefinition<TArgs, TData>` with `TArgs` and `TData` inferred from `def`. Accepts either a static `TData` value or a fake handler function `(args: TArgs, ctx: { readonly signal: AbortSignal }) => TData | Promise<TData>` (zero-arg overloads accept `() => TData | Promise<TData>`).
    - `stubError(def, error)` — creates a `GyroStub` that rejects with `error` (or calls `(args, ctx) => unknown` if a function is provided) whenever `def` is executed.
    - `GyroTestingController` (injectable via `TestBed.inject(GyroTestingController)`):
      - `stub(def, valueOrHandler): void` — registers or replaces a declarative stub at runtime.
      - `stubError(def, error): void` — registers or replaces an error stub at runtime.
      - `clearStub(def): void` — removes a declarative stub so subsequent calls to `def` are captured as pending.
      - `expectOne(def, match?): TestCall<TArgs, TData>` — drains and returns the single matching pending call, throwing if zero or more than one match.
      - `match(def, match?): TestCall<TArgs, TData>[]` — drains and returns all matching pending calls.
      - `expectNone(def, match?): void` — throws if any pending call matches.
      - `verify(): void` — throws if any pending call remains unmatched.
      - Optional `match` parameter accepts either an exact `TArgs` value (compared by canonical JSON equality, matching `QueryEngine`'s args key serialization) or a `MatchPredicate<TArgs>` (`(args: TArgs) => boolean`).
    - `TestCall<TArgs, TData>`: `{ readonly args: TArgs; readonly signal: AbortSignal; readonly aborted: boolean; flush(data: TData): void; error(err: unknown): void }`. `flush` and `error` settle the intercepted call synchronously (matching `HttpTestingController`), and calling either on an already-settled call throws.
    - `testDefinition(def)` — polymorphic direct, cache-free runner executing `def.setup()` inside `TestBed.runInInjectionContext`, returning a handle inferred from the definition kind:
      - For `QueryDefinition<TArgs, TData>` (`QueryTestHandle<TArgs, TData>`): `{ run(...argsAndOpts): Promise<TData>; tags(...args): readonly Tag[] }`.
      - For `MutationDefinition<TArgs, TData>` (`MutationTestHandle<TArgs, TData>`): `{ run(...argsAndOpts): Promise<TData>; invalidates(...argsAndResult): readonly Tag[] }`.
      - For `ActionDefinition<TArgs, TData>` (`ActionTestHandle<TArgs, TData>`): `{ run(...argsAndOpts): Promise<TData> }`.
      - Zero-arg definitions omit `args` (`run(options?)`, `tags()`, `invalidates(result)`). `DefinitionRunOptions` is `{ readonly signal?: AbortSignal }` (defaulting to a fresh `AbortController().signal`).
    - Exported types: `GyroStub`, `TestCall`, `MatchPredicate`, `QueryTestHandle`, `MutationTestHandle`, `ActionTestHandle`, `DefinitionRunOptions`.
- **Structure:**
  - `QueryEngine` injects `ɵGYRO_HANDLER_INTERCEPTOR` with `{ optional: true }` and delegates query, mutation, and action handler execution to it when present, leaving Setup Factory resolution, caching, deduplication, `SKIP`, `tagIndex`, `invalidates`, and `reset()` untouched.
  - `ng-gyro/testing` imports only from `'ng-gyro'`, `@angular/core`, and `@angular/core/testing`, organized into focused modules for the testing controller/stubs, the `TestCall` handle and canonical args matching, and `testDefinition`.
  - The demo's task API tests adopt `testDefinition`, and isolated component unit tests for `TaskList` and `TaskDetail` adopt `provideGyroTesting` and `GyroTestingController` (leaving the MSW-backed integration tests on `App` intact).
- **Dependencies:** Zero new runtime or dev dependencies. `ng-gyro` keeps `@angular/core` and `@angular/common` as its only peers, stays within its 4 kB gzip `size-limit` budget, and `ng-gyro/testing` stays within its 10 kB gzip `size-limit` budget, both free of RxJS and zone.js.

## Testing Decisions

- **Seam 1, `ng-gyro/testing` public API in Vitest.** `TestBed` host component specs import only from `ng-gyro` and `ng-gyro/testing` to prove: declarative `stub` / `stubError` in `provideGyroTesting` and at runtime (`controller.stub`, `stubError`, `clearStub`), strict pending capture for unstubbed definitions, `expectOne` / `match` / `expectNone` / `verify` (with no matcher, canonical args equality, and predicate), synchronous `flush` / `error` (and double-settle errors), overlapping out-of-order calls and Trailing Refetch races, abort observation on `injectGyro().reset()`, real `QueryEngine` behavior (caching, dedup, `SKIP`, mutation-driven tag Invalidation triggering refetches, Setup Factory execution, Standard Schema bypass on mocked responses), per-`TestBed` isolation, and `testDefinition` across queries, mutations, and actions (including `HttpTestingController`, controlled `Subscribable` unsubscription on abort, `SchemaValidationError`, `tags`, and `invalidates`). Type inference is asserted with `expectTypeOf`. Build and size budgets are proven via `pnpm build` and `pnpm size`. `QueryEngine` and `ɵGYRO_HANDLER_INTERCEPTOR` are never tested directly.
- **Seam 2, demo Vitest specs.** Migrate the demo's task API unit tests from manual `TestBed.runInInjectionContext(def.setup)` to `testDefinition`, and add isolated `TaskList` and `TaskDetail` component unit tests using `provideGyroTesting` + `GyroTestingController` (covering loading, rendered data, error, and edit/save invalidation flows without MSW), while keeping existing `App` MSW integration specs and Playwright e2e tests passing unchanged.
- **Prior art:** existing `injectQuery` / `injectMutation` / `injectAction` `TestBed` specs using minimal host components, `vi.waitFor`, `controlledSubscribable`, and `expectTypeOf`, plus the demo's `HttpTestingController` specs.

## Out of Scope

- Testing helpers for polling, SSE, or WebSocket change channels and the Coalescing Window (Epic 5).
- Testing helpers for `setQueryData`, the Optimistic Layer, or optimistic rollback hooks (Epic 6).
- Testing helpers for `definePaginatedQuery` and Sequential Cursor-Chain Revalidation (Epic 7).
- Pass-through / partial-mocking mode that falls through to real Handlers for unstubbed definitions.
- Replacing `QueryEngine` with a fake signal/ref layer.
- A fake HTTP or transport adapter (superseded by ADR-0003 and ADR-0007; `HttpTestingController` and MSW already cover transport-level tests).

## Further Notes

- ADR-0003 and ADR-0007 established that `ng-gyro` has no engine adapter and no `ng-gyro/rest` helper, so `ng-gyro/testing` intercepts at the definition Handler boundary rather than swapping an adapter.
- Because Setup Factories execute in the component harness to resolve `tags` and `invalidates`, any DI dependency a Setup Factory `inject()`s (such as `HttpClient`) must be provided in `TestBed`, even though its Handler is never called.
- Design (`gyro.4`) will settle the exact exported function and class names, stub/controller API ergonomics, the minimal internal seam on `QueryEngine` that keeps core `ng-gyro` under its 4 kB gzip budget, and the demo test updates.
