# Spec: Queries

**Epic:** 3.1

## Problem Statement

`ng-gyro` exports only a placeholder. An Angular developer who wants to read data from a backend still writes a `resource()` or an `HttpClient` call per component, and has no shared cache, no request dedup and no tags that a later write could invalidate. Every Epic after this one (mutations, the REST helper, the testing kit, update strategies, optimistic updates, pagination) builds on a read path that does not exist yet.

## Solution

A developer declares tags with `defineTag` and reads with `defineQuery`. A query definition is a module export that wraps any async function, can take a setup factory to `inject()` services, can declare the tags it belongs to, and can take a Standard Schema that validates the result and drives the inferred `data` type. A component passes the imported definition to `injectQuery`, optionally with `SKIP`, and gets back a ref of read-only signals: `data`, `error`, `status`, `isLoading` and `isFetching`. Every component asking for the same definition and args shares one Cache Entry and one in-flight request. Data stays fresh until invalidated, so remounting on a cached entry fetches nothing, and unsubscribed entries wait in a bounded LRU idle set. The engine works with no setup, and `provideGyro()` only overrides config. Each root injector gets its own cache. On the server, queries stay loading and fetch nothing. The demo lists tasks and shows one through `ng-gyro` instead of a raw `resource()`.

## User Stories

1. As an app developer, I want to declare a static tag with `defineTag`, so that queries can join a broad invalidation scope such as all tasks.
2. As an app developer, I want to declare a parameterized tag with typed arguments, so that queries can join a narrow scope such as one task by id or tasks by status.
3. As an app developer, I want tags to be branded values, so that a plain string cannot be passed where a tag is expected.
4. As an app developer, I want to define a query with `defineQuery` around any async function of `(args, ctx)`, so that I can read from any backend, SDK or local source.
5. As an app developer, I want a query's args and data types inferred from its function, so that I never write generics at the definition or the call site.
6. As an app developer, I want a query to identify itself by its module export, so that I don't have to invent and keep unique a string key.
7. As an app developer, I want to group queries with ES modules (`import * as tasks`), so that grouping costs nothing.
8. As an app developer, I want a query to declare the tags it belongs to, resolved from its typed args, so that later writes and change events can invalidate it.
9. As an app developer, I want a query to take a setup factory in place of its config, so that it can `inject()` services such as an HTTP client or an auth token source.
10. As an app developer, I want the setup factory to run once, lazily, per root injector, so that it pays its cost only when first used and never leaks between apps.
11. As an app developer, I want a query to take an optional Standard Schema for its result, so that a backend that breaks its contract fails visibly.
12. As an app developer, I want `data`'s type inferred from the schema when one is given, so that the validated type is the one my components see.
13. As an app developer, I want a result that fails its schema to become the query's error, carrying the schema's issues, so that invalid data never reaches `data`.
14. As a component author, I want to pass an imported query definition to `injectQuery`, so that a component needs one line and nothing else injected.
15. As a component author, I want `injectQuery` to follow reactive args, so that the query switches entries when an input or route param changes.
16. As a component author, I want to pass `SKIP` instead of args, so that a query waits until its args exist (for example, until a route param resolves).
17. As a component author, I want a skipped query to report `status: 'idle'`, so that I can tell "not asked yet" apart from "loading".
18. As a component author, I want the ref's fields to be read-only signals, so that I read them in templates and `computed`s with nothing to subscribe to or clean up.
19. As a component author, I want `status` to be one of `'idle' | 'pending' | 'success' | 'error'`, so that I can switch a template on one value.
20. As a component author, I want `isLoading` to be true only when there is no data yet and a fetch is running, so that a first-load spinner never flashes over existing data.
21. As a component author, I want `isFetching` to be true during any fetch, so that I can show a quiet refresh hint while data stays visible.
22. As a component author, I want the ref to reset to the new entry when args change, so that a detail view never shows another entry's data.
23. As a component author, I want an already-cached entry to show at once when args change to it, so that moving back to something I saw costs nothing.
24. As a component author, I want a failed fetch to keep the last good `data` beside `error`, so that a server blip doesn't wipe the screen.
25. As a component author, I want the next successful fetch to clear the error, so that the ref recovers without my help.
26. As a component author, I want an errored entry to be retried on the next subscribe, so that a failure is never cached for good and never retried in a loop.
27. As a component author, I want no automatic retries, so that a failing backend sees one request per subscribe or invalidation, not a storm.
28. As an app developer, I want every subscriber to the same definition and args to share one Cache Entry, so that two components showing the same task stay identical.
29. As an app developer, I want concurrent subscribers to the same entry to share one in-flight request, so that a page with many components showing one task sends one request.
30. As an app developer, I want a remount on a cached entry to fetch nothing, so that navigating back and forth is instant and quiet.
31. As an app developer, I want a fetch whose last subscriber leaves to still finish and fill the cache, so that a quick back-and-forth between routes shows data without a second request.
32. As an app developer, I want `ctx` to carry an `AbortSignal`, so that my fetch function can pass it on and `reset()` in `3.2` can cancel in-flight work.
33. As an app developer, I want unsubscribed entries kept in a bounded LRU idle set, so that recently used data stays warm while memory stays bounded.
34. As an app developer, I want the least recently used idle entry evicted when the set is full, so that cache lifetime needs no timers.
35. As an app developer, I want a subscribed entry never evicted, so that what is on screen is never dropped.
36. As an app developer, I want `injectQuery` to work with no provider set up, so that trying Gyro takes one import.
37. As an app developer, I want an optional `provideGyro({ ... })` to override config such as the idle set size, so that tuning has one obvious home.
38. As an app developer, I want each root injector to hold its own cache, so that two apps on one page, each TestBed and each SSR request are isolated.
39. As an app developer, I want queries on the server to stay `pending` and fetch nothing, so that an SSR app renders and hydrates without Gyro breaking it.
40. As a library author, I want the shared MSW handlers to serve tasks from an in-memory store, with both the list and a single task by id, so that the demo, Vitest and Playwright read the same domain.
41. As a library author, I want the demo to list tasks through `injectQuery`, so that the read path is visible in a running app.
42. As a library author, I want the demo to show one task through a parameterized query, so that reactive args, `SKIP` and the per-args cache are visible.
43. As a library author, I want the demo to show that moving from the list to a task and back reuses the cache, so that dedup and fresh-until-invalidated are proven in a real browser.
44. As a library author, I want the core entry point to stay inside its size budget with the engine in it, so that "every byte earns its place" holds from the first engine code.
45. As a library author, I want the engine written without RxJS and without zone.js, so that the "signals only" value holds in the code that every later Epic builds on.

## Implementation Decisions

- **Data:** Nothing persists; the cache is in memory, per root injector.
  - A Cache Entry is found by definition reference, then by its args serialized stably (sorted object keys, `undefined` fields dropped), in a `Map<definition, Map<argsKey, entry>>`. A zero-arg query has a single entry. Args must be JSON-like values: primitives, arrays and plain objects.
  - Each entry already holds what later Epics extend: authoritative `serverData`, a monotonic `serverVersion`, its resolved tags, subscriber count, in-flight promise and `AbortController`, `stale`, and the signals the ref reads. The engine keeps a Tag Index from tag to entries, filled when an entry is created, though nothing invalidates yet.
  - The LRU idle set holds unsubscribed entries in least-recently-used order, capped at `maxIdleEntries` (default 100). An entry leaves the set when it is subscribed again and is evicted, Tag Index included, when the set overflows. `0` keeps no idle entries.
  - The mocks keep an in-memory task store on the existing `Task` model, reset between tests.
- **Contract** (all from the primary `ng-gyro` entry point):
  - `defineTag(name)` returns a static tag factory and `defineTag((...args) => string)` a parameterized one, both producing the branded `Tag`, as in the spike.
  - `defineQuery(config | () => config)`, with config `{ handler(args, ctx), tags?, schema? }`. Args are inferred from `handler`'s first parameter; an untyped first parameter means a zero-arg query. `tags` is `Tag[]` or `(args) => Tag[]`, resolved against `NoInfer` args. `ctx` is `{ signal: AbortSignal }`. `data` is the schema's output type when `schema` is given, otherwise what `handler` resolves to. A function argument is the Setup Factory, run in the root injector on first use and cached per root injector. The definition object itself holds no state.
  - `injectQuery(def)` for zero-arg queries, `injectQuery(def, () => args | SKIP)` otherwise; a signal is passed as is. It must run in an injection context and takes no options. It returns a `QueryRef<TData>` of read-only signals: `data: Signal<TData | undefined>`, `error: Signal<unknown>`, `status: Signal<QueryStatus>`, `isLoading` and `isFetching`.
  - `QueryStatus` is `'idle' | 'pending' | 'success' | 'error'`. `SKIP` is an exported unique sentinel.
  - A thrown handler error reaches `error` untouched. A schema failure is an exported `SchemaValidationError extends Error` carrying the Standard Schema `issues`.
  - `provideGyro({ maxIdleEntries? })` returns `EnvironmentProviders`. Calling it is optional.
  - Exported types: `Tag`, `QueryDefinition`, `QueryContext`, `QueryRef`, `QueryStatus`, `GyroConfig`.
  - Mocks: `GET /api/tasks` returns `Task[]`; `GET /api/tasks/:id` returns `Task`, or 404 for an unknown id.
  - Demo: `/` lists tasks with a zero-arg query on `taskTags.all()`; `/tasks/:id` shows one with `injectQuery(tasks.byId, this.id)`, the id bound from the route as a signal input, validated by an ArkType schema, tagged `taskTags.byId(id)`. Each task links to its page and the page links back.
- **Structure:**
  - One internal engine service, `providedIn: 'root'` and not exported, owns the Cache Entries, the Tag Index, the LRU idle set and the Setup Factory results, holding entry state in Angular `signal`s. `provideGyro` only provides its config.
  - `injectQuery` is a thin adapter: it follows the args function, moves its subscription between entries when the serialized args change, and releases it on `DestroyRef`.
  - On the server (`PLATFORM_ID`) the service never calls a handler, so every ref stays `pending`.
  - The demo's definitions live in a task API module grouped as `import * as tasks`, with its tags beside them.
  - The Standard Schema v1 interface is copied into the library (ADR-0005).
- **Dependencies:** No runtime dependency is added to `ng-gyro`; `@angular/core` and `@angular/common` stay its only peers. Workspace-only devDependencies: ArkType for the demo and the schema specs (ADR-0005), and Tailwind (latest stable) for the demo's styling, with no component library (ADR-0006). The core entry point stays inside its existing 10 kB budget; `3.3` tightens it.

## Testing Decisions

- **Seam 1, the public API in Vitest.** A TestBed host component calls `injectQuery` on definitions built with `defineQuery` and `defineTag`, against `@gyro/mocks` through `msw/node`. Tests assert what the ref's signals show and how many requests MSW saw: dedup, cache hit on remount, args change, `SKIP`, errors with kept data, schema failure, the last subscriber leaving mid-fetch, LRU eviction through `provideGyro`, per-injector isolation across two TestBeds, and the server platform fetching nothing. Inference is asserted in the same specs with `expectTypeOf`. The engine service is never tested directly.
- **Seam 2, Playwright on the demo.** List, then a task, then back: the list appears with no second `GET /api/tasks`, and each entry is requested once.
- **Prior art:** the demo's TestBed spec waiting on `fixture.whenStable()` inside `vi.waitFor`, the shared `msw/node` setup that fails unhandled requests, and the existing e2e spec importing the seed tasks from `@gyro/mocks` to assert titles.

## Out of Scope

- `defineMutation`, `defineAction`, `injectMutation`, `injectAction`, tag invalidation, the trailing refetch, `ref.invalidate()`, tag `invalidate` and `reset()`: Epic `3.2`. Tags are declared and indexed here, but nothing invalidates them yet.
- The typed REST helper and `ng-gyro/rest`: Epic `3.3`. The demo's definitions call `fetch` or `HttpClient` directly until then.
- `ng-gyro/testing` and the component harness: Epic 4.
- Polling, SSE and WS change channels, and the Coalescing Window: Epic 5.
- `setQueryData`, the Optimistic Layer and the Server Version Guard: Epics 5 and 6.
- Paginated queries: Epic 7.
- Deep property signals on `data`. An opt-in helper can come later without changing the ref.
- Keeping the previous entry's data while new args load. A per-call opt-in can come later without breaking anyone.
- Full SSR with server fetching and transfer state.
- Refetch on window focus or reconnect, and timer-based staleness.
- An event timeline or devtools hook.
- Tree-shaking unused definitions out of an app bundle. Top-level `defineQuery` and `defineTag` calls survive the demo's production build today; worth its own look later.

## Further Notes

- The setup factory and the cache live per root injector, now recorded in ADR-0004.
- Tag design discipline from ADR-0001 applies from the first query: filtered lists join their filter tag (`byStatus`) rather than the coarse collection tag when cross-filter refetches matter. The demo's definitions should model that so `3.2` inherits good tags.
- The engine must already keep the structure ADR-0001 requires later (a Tag Index, authoritative `serverData` with a monotonic `serverVersion` per Cache Entry), so `3.2`, Epic 5 and Epic 6 extend it rather than rewrite it.
