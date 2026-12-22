# Core engine

The engine every later Epic builds on: module-level query, mutation and action definitions with inferred types, a shared cache with dedup and tag invalidation, `injectQuery` / `injectMutation` / `injectAction`, and direct `Subscribable` (Angular `HttpClient`) support in handlers.

## Decisions

- The engine is data-source agnostic: definitions wrap any async function, and REST support is a typed helper used inside it (ADR-0003).
- Definitions are module exports grouped by ES modules, with an optional setup factory run once in the root injector for DI (ADR-0004).
- A definition's identity is its export reference; no string key in v1.
- Three primitives: query (cached read), mutation (write that invalidates tags), action (one-off call that never touches the cache).
- Data is fresh until invalidated; a remount on a cached entry fetches nothing.
- Unsubscribed entries join a bounded LRU idle set; no timers govern cache lifetime.
- No automatic retries; an errored entry is stale and retried on the next subscribe or invalidation.
- Optional Standard Schema validates results only and drives the inferred data type.
- Imperative surface: `ref.invalidate()`, tag `invalidate` and `reset()` for logout; `setQueryData` waits for Epics 5 and 6.
- Handlers accept `Promise<T>` or a structural `Subscribable<T>` (zero `rxjs` imports), so Angular `HttpClient` plugs straight into definitions without a separate REST helper (ADR-0007).
- SSR-safe and client-only: on the server, queries stay loading and fetch nothing; full SSR is a later Epic.

## Children

1. `01-queries` — `defineTag`, `defineQuery` with setup factory and result schema, the cache with dedup and the LRU idle set, `injectQuery` with `SKIP`, `provideGyro`, SSR-safety; the demo lists and shows tasks.
2. `02-mutations-and-actions` — `defineMutation` / `defineAction`, `injectMutation` / `injectAction`, tag invalidation with trailing refetch, `ref.invalidate()` / tag `invalidate` / `reset()`; the demo edits a task and every view refreshes.
3. `03-rest-helper` — `Subscribable<T>` return support in handlers so Angular `HttpClient` plugs straight in; the demo switches off `ApiClient` to `HttpClient` and the core budget is tightened.
