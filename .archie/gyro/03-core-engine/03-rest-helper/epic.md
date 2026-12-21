# Subscribable handlers and HttpClient integration

**Status:** ready-for-review

Handlers in `defineQuery`, `defineMutation` and `defineAction` accept structural `Subscribable<T>` return values (such as Angular `HttpClient` Observables) alongside `Promise<T>` with zero `rxjs` imports. The demo switches off its local `ApiClient` to `HttpClient`, and the core `ng-gyro` size budget is tightened.

## Decisions

- Handlers return `Promise<T> | Subscribable<T>` (structural `{ subscribe(...) }` interface, zero `rxjs` imports in `ng-gyro`), dropping the separate `ng-gyro/rest` helper (ADR-0007).
- `Subscribable<T>` uses first-value semantics (matching `httpResource` / `firstValueFrom`): resolve on the first `next` and immediately unsubscribe, reject with an `Error` if it completes without emitting, and unsubscribe on `ctx.signal` abort.
- The demo's task definitions switch from `ApiClient` to Angular `HttpClient` (`provideHttpClient(withFetch())`) using plain `/api/...` paths, and `ApiClient` is removed.
- Core `ng-gyro` gzipped `size-limit` budget is tightened from `10 kB` to `4 kB`.
