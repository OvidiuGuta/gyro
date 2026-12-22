# Spec: Subscribable handlers and HttpClient integration

**Epic:** 3.3

## Problem Statement

`defineQuery`, `defineMutation` and `defineAction` currently require Handlers to return a `Promise<T>`. In Angular apps, `HttpClient` — along with many existing Angular services — returns an `Observable<T>`. Consumers who want Angular's `HttpClient` (with its interceptors, `withFetch()`, `HttpTestingController`, and future SSR transfer cache) have to wrap every call in `firstValueFrom` (re-introducing RxJS boilerplate and losing automatic cancellation on abort) or build a custom `fetch` wrapper (as the demo currently does with `ApiClient`). Meanwhile, the core `ng-gyro` entry point still sits under a loose 10 kB placeholder `size-limit` budget even though the core engine is complete.

## Solution

`defineQuery`, `defineMutation` and `defineAction` accept Handlers returning either `Promise<T>` or a structural `Subscribable<T>` (any object with `.subscribe({ next, error, complete })` returning `{ unsubscribe() }`) — requiring zero `rxjs` imports in `ng-gyro` and no separate REST helper entry point. When a Handler returns a `Subscribable<T>`, the engine bridges it using first-value semantics (matching Angular's `httpResource` and `firstValueFrom`): resolving on the first `next` and immediately unsubscribing, rejecting with an `Error` if it completes without emitting, propagating `error` emissions (such as `HttpErrorResponse`), and unsubscribing automatically when `ctx.signal` aborts. Type inference flows from `Subscribable<T>` identically to `Promise<T>`, and optional Standard Schema validation runs on the emitted value before it reaches the cache or ref. The demo's task definitions (`list`, `byId`, `update`) switch from its local `ApiClient` to Angular `HttpClient` (with `provideHttpClient(withFetch())` and plain `/api/...` paths), `ApiClient` is removed, and the core `ng-gyro` gzipped `size-limit` budget is tightened from `10 kB` to `4 kB`.

## User Stories

1. As an app developer, I want a `defineQuery` Handler to return an Angular `HttpClient` `Observable<T>` (or any structural `Subscribable<T>`) directly, so that I can use `HttpClient` and its interceptors without `firstValueFrom` or a custom REST wrapper.
2. As an app developer, I want `defineMutation` and `defineAction` Handlers to accept `Subscribable<T>` return values as well as `Promise<T>`, so that writes and one-off operations (such as `HttpClient.post`, `patch`, `delete`, or `blob`/`FormData` calls) work with the same ergonomics as queries.
3. As an app developer, I want `ng-gyro` to infer `TData` from `Subscribable<T>` (such as `Observable<Task[]>`) identically to `Promise<Task[]>`, so that call sites stay generic-free and fully typed.
4. As an app developer, I want a `Subscribable`-returning Handler paired with an optional Standard Schema (`schema`) to validate the emitted value and use the schema's output type as `TData`, so that `http.get('/api/tasks/1')` with `schema: TaskSchema` needs no type parameter.
5. As an app developer, I want a `Subscribable<T>` that emits a value to resolve on the first `next` and immediately unsubscribe, so that multi-emission observables (such as `Subject` or `BehaviorSubject`) never leak subscriptions.
6. As an app developer, I want a `Subscribable<T>` that emits synchronously inside `.subscribe()` (such as `of(value)`) to resolve cleanly and still unsubscribe without throwing, so that synchronous test or cached observables work reliably.
7. As an app developer, I want a `Subscribable<T>` that completes without emitting any value (such as `EMPTY`) to reject with an `Error`, so that queries, mutations and actions transition to `error` rather than hanging indefinitely.
8. As an app developer, I want a `Subscribable<T>` that emits an error (such as Angular's `HttpErrorResponse`) to reject with that exact error value, so that `ref.error()` and `mutateAsync` / `runAsync` receive the untouched error.
9. As an app developer, I want aborting `ctx.signal` (on query cancellation or cache `reset()`) to unsubscribe an in-flight `Subscribable<T>` immediately, so that handlers calling `HttpClient` get automatic request cancellation without manually forwarding `ctx.signal`.
10. As an app developer, I want an already-aborted `ctx.signal` to reject without subscribing to the `Subscribable<T>`, so that cancelled work never starts an HTTP request.
11. As an app developer, I want `Promise<T>`-returning Handlers to continue working identically alongside `Subscribable<T>`, so that `fetch`, SDKs and async functions remain first-class.
12. As an app developer, I want `ng-gyro` to remain completely free of `rxjs` imports and `@angular/common/http` dependencies, so that Gyro's zero-RxJS and data-source-agnostic values hold.
13. As a library author, I want the demo's task definitions (`list`, `byId`, `update`) to inject Angular `HttpClient` directly using plain `/api/...` paths and remove `ApiClient`, so that the demo and Playwright e2e prove `HttpClient` + `Subscribable` integration end to end in a real browser.
14. As a library author, I want the core `ng-gyro` gzipped `size-limit` budget tightened from `10 kB` to `4 kB`, so that core bundle size is guarded against regressions.

## Implementation Decisions

- **Data:** Not applicable — nothing persists and no new state is added to `QueryEngine` or `CacheEntry`.
- **Contract:**
  - `defineQuery`, `defineMutation` and `defineAction` widen `handler`'s return type from `Promise<TResult>` to `Promise<TResult> | Subscribable<TResult>`.
  - `Subscribable<T>` is an internal structural interface (`{ subscribe(observer: { next: (value: T) => void; error: (err: unknown) => void; complete: () => void }): { unsubscribe(): void } }`), not exported from `ng-gyro` (matching `StandardSchemaV1` and Angular).
  - Type inference extracts `TResult` from either `Promise<TResult>` or `Subscribable<TResult>`, and an optional Standard Schema (`schema`) validates the resolved/emitted value and drives the inferred `TData`.
  - First-value settlement semantics: when a Handler returns a `Subscribable<T>`, Gyro subscribes once, resolves on the first `next` and immediately unsubscribes (handling synchronous emissions inside `.subscribe()` safely), rejects with an `Error` if `complete` fires before any `next`, rejects with the untouched error passed to `error` (such as `HttpErrorResponse`), unsubscribes immediately when `ctx.signal` aborts, and rejects without subscribing if `ctx.signal.aborted` is already `true`.
  - `Promise<T>`-returning Handlers keep identical behavior, and `ng-gyro` adds no new public exports.
  - Demo: `appConfig` provides `provideHttpClient(withFetch())`; the demo's task definitions (`list`, `byId`, `update`) inject `HttpClient` directly with plain `/api/tasks` and `/api/tasks/:id` paths; `ApiClient` is removed.
- **Structure:**
  - One shared internal bridge helper detects a `Subscribable` (via `typeof value.subscribe === 'function'`) and turns it into a `Promise<T>` wired to `ctx.signal`.
  - `defineQuery`, `defineMutation` and `defineAction` wrap `handler` inside `setup()` through this bridge (before optional `validate(schema, ...)`), so `ResolvedQuery`, `ResolvedMutation`, `ResolvedAction` and `QueryEngine` stay unchanged.
  - The `size-limit` configuration tightens `ng-gyro` from `10 kB` to `4 kB` gzipped.
- **Dependencies:** No runtime or dev dependencies are added. `ng-gyro` keeps `@angular/core` and `@angular/common` as its only peers, with zero `rxjs` imports (enforced by ESLint) and zero `@angular/common/http` imports. The demo imports `HttpClient`, `provideHttpClient` and `withFetch` from `@angular/common/http`.

## Testing Decisions

- **Seam 1, the public API in Vitest.** TestBed host components exercise `defineQuery`, `defineMutation`, `defineAction`, `injectQuery`, `injectMutation`, `injectAction` and `injectGyro` with:
  - Hand-crafted `Subscribable<T>` handlers covering async emission, synchronous emission inside `.subscribe()`, multi-emission unsubscribing after the first `next`, empty completion rejecting with an `Error`, error emission propagation, `AbortSignal` unsubscription on query cancellation and `reset()`, already-aborted signal skipping `.subscribe()`, optional Standard Schema validation, and `expectTypeOf` type inference.
  - Real Angular `HttpClient` handlers: `provideHttpClient()` + `HttpTestingController` (asserting request cancellation on abort, untouched `HttpErrorResponse` propagation, and `HttpInterceptorFn` execution) and `provideHttpClient(withFetch())` against `@gyro/mocks` via `msw/node`.
  - Neither `QueryEngine` nor the internal bridge helper is tested directly.
- **Seam 2, Playwright on the demo.** The existing Playwright task e2e suite runs unchanged against the demo now wired to `HttpClient` + `Subscribable` handlers (listing tasks, viewing detail, editing title/status with live header refresh, and manual refresh), proving real browser `HttpClient` + MSW integration end to end.
- **Prior art:** the existing `injectQuery`, `injectMutation` and `injectAction` TestBed specs using controlled handlers and `vi.waitFor`, the shared `msw/node` setup failing unhandled requests, and the existing Playwright task e2e suite.

## Out of Scope

- A separate `ng-gyro/rest` entry point or built-in `baseUrl` / client factory helper: Angular's `HttpClient` and `HttpInterceptorFn` cover HTTP transport and cross-cutting concerns directly (ADR-0007).
- Streaming / multi-emission live queries from long-lived Observables: `Subscribable<T>` is single-fetch (first-value) semantics; realtime updates belong to Epic 5.
- `httpResource` or signal-returning Handlers.
- `ng-gyro/testing` component harness or fake helpers: Epic 4.
- Polling, SSE, WebSocket change channels, `setQueryData`, optimistic updates, and pagination: Epics 5–7.

## Further Notes

- ADR-0007 records the decision to accept structural `Subscribable<T>` return values instead of shipping `ng-gyro/rest`, amending ADR-0003.
- Design (`3.3`) will settle the exported `Subscribable` / `HandlerResult` types (if exported), the internal bridge and error message on empty completion, how `Promise` vs `Subscribable` is distinguished, and the Vitest + Playwright test seams.
