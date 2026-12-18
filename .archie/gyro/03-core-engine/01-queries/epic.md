# Queries

**Status:** ready-for-review

The read path: `defineTag`, `defineQuery` with its setup factory and optional result schema, the shared cache with request dedup and the LRU idle set, `injectQuery` with `SKIP`, `provideGyro`, and SSR-safety. The demo lists tasks and shows one.

## Decisions

- The cache and each setup-factory result live per root injector, so every app, TestBed and SSR request is isolated.
- The query ref exposes read-only signals: `data`, `error`, `status` (`'idle' | 'pending' | 'success' | 'error'`), `isLoading` (no data yet, fetching) and `isFetching` (any fetch); `SKIP` gives `'idle'`.
- No deep property signals in v1; an opt-in helper can come later without changing the ref.
- On args change the ref resets to the new entry and never shows another entry's data.
- A failed fetch keeps the last good `data` beside `error`; the next success clears it.
- A fetch whose last subscriber leaves still finishes and fills the cache; `ctx.signal` aborts only on `reset()`.
- `provideGyro()` is optional and only overrides config; the engine works with no setup.
- A result failing its schema is the query's error, with the schema's issues; invalid data never reaches `data`.
