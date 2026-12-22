# Handlers accept Subscribable return values instead of shipping a REST helper

`defineQuery`, `defineMutation` and `defineAction` handlers return either a `Promise<T>` or a structural `Subscribable<T>` (any object with `.subscribe({ next, error, complete })` returning `{ unsubscribe() }`), which the engine bridges internally with zero `rxjs` imports. We chose this over shipping a separate `ng-gyro/rest` helper wrapping `HttpClient` because Angular's `HttpClient` already provides every HTTP verb, payload type, query/header option, interceptor pipeline, `withFetch()`, `HttpTestingController` and SSR transfer cache — wrapping it only duplicated its API to convert `Observable<T>` to `Promise<T>`. Accepting `Subscribable<T>` lets consumers call `HttpClient` (or any Observable-returning Angular service) directly in handlers with automatic unsubscription on abort. Amends ADR-0003 by dropping the separate REST helper. Decided while re-scoping Epic 3.3, 2026-12-21.

## Consequences

- No `ng-gyro/rest` entry point is shipped; core `ng-gyro` stays free of both `rxjs` and `@angular/common/http`.
- Handlers calling `HttpClient` do not need to forward `ctx.signal` manually — aborting a query or calling `reset()` unsubscribes the underlying `Subscribable`.
- Base URLs, auth headers and logging live in Angular `HttpClient` interceptors (or app code), not in Gyro.
