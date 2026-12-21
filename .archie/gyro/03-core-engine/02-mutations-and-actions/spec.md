# Spec: Mutations and actions

**Epic:** 3.2

## Problem Statement

`ng-gyro` supports cached reads with `defineQuery`, `defineTag` and `injectQuery`, and indexes every Cache Entry by its tags — but nothing can write data or invalidate tags yet. An app developer still has to call the backend manually for writes, track pending and error state by hand, and has no way to refresh affected queries, manually re-fetch a query, invalidate by tag, or clear the cache on logout.

## Solution

A developer declares writes with `defineMutation` and cache-free one-off operations with `defineAction`, both as module exports wrapping any async Handler with an optional Setup Factory and an optional Standard Schema for results. Components consume them through `injectMutation` and `injectAction`, receiving signal refs (`isPending`, `lastResult`, `error`, `status`) with both a fire-and-forget trigger (capturing errors on the ref without unhandled rejections) and an async trigger returning a rejecting `Promise`. Overlapping calls on one ref run concurrently while ref signals follow only the latest-started call and `isPending` stays true until every in-flight call settles; calls survive component destruction and still invalidate tags on success. When a mutation succeeds, its `invalidates` tags mark unsubscribed matching Cache Entries stale with zero background fetches, refetch subscribed matching entries in one coordinated pass, and queue at most one Trailing Refetch on any entry already in flight. Mutations settle immediately on handler success without waiting for refetches. Callers can also refresh a single query with `ref.invalidate()`, invalidate one or more tags imperatively, and clear the entire cache on logout with `reset()` (aborting in-flight query fetches and resetting mounted refs to `idle` without automatic refetching). The demo lets the user edit a task's title and status, refreshes a persistent header summary live alongside the detail and list views, and offers a manual refresh button.

## User Stories

1. As an app developer, I want to define a mutation with `defineMutation` around any async Handler `(args, ctx)`, so that I can perform writes against any backend, SDK or local source.
2. As an app developer, I want a mutation's args and result types inferred from its Handler, so that I never write generics at the definition or the call site.
3. As an app developer, I want a mutation to support zero-arg Handlers as well as typed-arg Handlers, so that parameterless writes need no dummy argument.
4. As an app developer, I want a mutation to take an optional Setup Factory in place of its config, run lazily once per root injector, so that it can `inject()` services without leaking state between apps or tests.
5. As an app developer, I want a mutation to take an optional Standard Schema for its result, so that invalid write responses become a `SchemaValidationError` and the validated output type becomes the inferred result type.
6. As an app developer, I want a mutation to declare `invalidates` as a static list of Tags or a function `(args, result) => Tag[]` with inferred types, so that a successful write refreshes every affected query scope.
7. As an app developer, I want a failed mutation (handler throw or schema validation failure) to never invalidate any tags, so that a rejected write does not trigger unnecessary refetches.
8. As an app developer, I want to define a one-off operation with `defineAction` around any async Handler `(args, ctx)` with an optional Setup Factory and optional result Standard Schema, so that calls like exports or uploads get the same inferred signal ref without touching the cache.
9. As an app developer, I want `defineAction` to reject cache concerns (no `invalidates`, no tags), so that actions stay clearly separate from mutations.
10. As a component author, I want to pass an imported mutation or action definition to `injectMutation` or `injectAction`, so that using a write or action takes one line and nothing else injected.
11. As a component author, I want mutation and action refs to expose read-only signals for `isPending`, `lastResult`, `error` and `status`, so that templates and `computed`s react with no subscriptions or cleanup.
12. As a component author, I want a fire-and-forget trigger on mutation and action refs that captures errors in `error` without producing an unhandled promise rejection, so that template `(click)` handlers stay safe.
13. As a component author, I want an async trigger on mutation and action refs that returns `Promise<TResult>` and rejects on error while also updating the ref's signals, so that component methods can `await` writes and use `try/catch`.
14. As a component author, I want a mutation call to settle (`isPending` and its returned promise) as soon as its Handler and schema succeed, without waiting for invalidated queries to finish refetching, so that dialogs close and navigation proceeds promptly while views show `isFetching`.
15. As a component author, I want overlapping calls on the same mutation or action ref to run concurrently, so that rapid writes on different items from one list component all execute and invalidate.
16. As a component author, I want `lastResult`, `error` and `status` on a mutation or action ref to reflect only the latest-started call, so that an older slow response never overwrites a newer call's outcome.
17. As a component author, I want `isPending` on a mutation or action ref to remain `true` until every in-flight call on that ref has settled, so that the UI never looks idle while a write is still running.
18. As a component author, I want an in-flight mutation or action to run to completion (and for a mutation, still invalidate tags) even if the component holding the ref is destroyed mid-flight, so that saving and immediately closing a view or navigating away never drops the write or leaves other views stale.
19. As an app developer, I want tag invalidation to resolve matching Cache Entries through the Tag Index and refetch every currently subscribed matching entry in one coordinated pass, so that all live views showing affected data refresh together.
20. As an app developer, I want an entry matched by multiple invalidated tags in the same invalidation pass to refetch only once, so that overlapping tags never duplicate network requests.
21. As an app developer, I want unsubscribed matching Cache Entries to be marked `stale` with zero background fetches, so that off-screen views cost no network traffic until visited again.
22. As an app developer, I want a `stale` Cache Entry to refetch automatically when a component next subscribes to it (while keeping its prior `data` visible with `isFetching: true` and `isLoading: false`), so that returning to a previously visited view refreshes smoothly without flashing an empty spinner.
23. As an app developer, I want an invalidation arriving while a Cache Entry already has a fetch in flight to set a Trailing Refetch rather than issuing a parallel fetch or dropping the invalidation, so that at most one follow-up fetch runs once the in-flight fetch settles and no server update is lost.
24. As an app developer, I want multiple invalidations arriving during one in-flight fetch to collapse into a single Trailing Refetch, so that bursty writes never queue a chain of redundant refetches.
25. As an app developer, I want a Trailing Refetch to skip running if the entry's last subscriber left before the in-flight fetch settled, leaving the entry `stale` instead, so that unmounted views do not trigger background refetches.
26. As a component author, I want `ref.invalidate()` on a `QueryRef` to invalidate that ref's current Cache Entry (refetching if active, queuing a Trailing Refetch if already fetching, and doing nothing if the query is currently `SKIP`ped), so that a view can offer a manual refresh button.
27. As an app developer, I want an imperative tag `invalidate` function that accepts one or more `Tag`s and runs the same tag invalidation path as a mutation, so that non-mutation events (such as a manual action or external callback) can refresh affected queries.
28. As an app developer, I want an imperative `reset()` function that drops all Cache Entries and aborts every in-flight query fetch, so that logging out immediately clears user data and cancels stale requests.
29. As an app developer, I want mounted `QueryRef`s to reset to empty (`idle`, no `data`, no `error`) when `reset()` runs and not automatically refetch, so that components tearing down during logout do not fire unauthenticated requests.
30. As an app developer, I want a query whose component mounts, changes args, or is invalidated after `reset()` to fetch fresh data into the new cache, so that logging in as another user works cleanly in the same app session.
31. As an app developer, I want an in-flight mutation that started before `reset()` not to invalidate tags in the post-reset cache when it settles, so that a slow pre-logout write cannot trigger requests for the next session.
32. As an app developer, I want mutations, actions, tag invalidation and `reset()` to stay isolated per root injector and SSR-safe (never firing network work during server rendering), so that multi-app pages, TestBeds and SSR apps behave reliably.
33. As a library author, I want the shared MSW handlers to support updating a task's title and status in the in-memory task store, so that library tests, the demo and Playwright exercise real write-then-refetch flows.
34. As a library author, I want the demo to display a persistent header summary driven by the task list query and let the user edit a task's title and status on the task detail view, so that editing a task visibly refreshes the header live, the detail view, and the task list when navigating back.
35. As a library author, I want the demo to include a manual refresh control wired to `ref.invalidate()`, so that imperative query invalidation is visible and testable in a real browser.
36. As a library author, I want the core `ng-gyro` entry point to stay within its size budget and remain free of RxJS and zone.js, so that Gyro's core values hold across the write path.

## Implementation Decisions

- **Data:** Nothing persists; all state stays in memory, per root injector, inside the internal `QueryEngine`.
  - Each `CacheEntry` gains `stale` (boolean, default `false`) and `pendingRefetch` (boolean, default `false`). Marking an unsubscribed entry stale sets `stale = true` with zero background fetches; on next subscribe, a `stale` entry refetches while keeping its prior `serverData` visible (`isFetching: true`, `isLoading: false`).
  - `QueryEngine` keeps a monotonic `epoch` counter bumped on `reset()` and tracks active mutation/action `AbortController`s. A mutation captures `epoch` when started and skips tag invalidation if `epoch` advanced before it settles.
  - On `reset()`, every cached entry is dropped from the cache and Tag Index, every in-flight query and write `AbortController` is aborted, and mounted `QueryRef`s detach into `idle` (no `data`, no `error`, no automatic refetch) until args change, remount, or `ref.invalidate()`.
  - `@gyro/mocks` extends the in-memory task store with `PATCH /api/tasks/:id`, updating `title` and/or `status`, bumping `version` and `updatedAt`, and returning the updated `Task` (or `404` for an unknown id).
- **Contract** (all from the primary `ng-gyro` entry point):
  - `defineMutation(config | () => config)`, with config `{ handler(args, ctx), invalidates?, schema? }`. Args are inferred from `handler`'s first parameter; an untyped first parameter means a zero-arg mutation (`void`). `invalidates` is `readonly Tag[]` or `(args: NoInfer<TArgs>, result: NoInfer<TData>) => readonly Tag[]`. `ctx` is `MutationContext` (`{ signal: AbortSignal }`), aborted only on `reset()`, never on component destroy. Optional Standard Schema `schema` validates the result and drives the inferred `TData`, throwing `SchemaValidationError` on failure. A function argument is a Setup Factory run once per root injector on first use.
  - `defineAction(config | () => config)`, with config `{ handler(args, ctx), schema? }`. Same inference, `ActionContext` (`{ signal: AbortSignal }`), optional `schema` and Setup Factory, with no `invalidates` and no cache interaction.
  - `injectMutation(def)` (injection context) returns `MutationRef<TArgs, TData>`: read-only signals `isPending: Signal<boolean>`, `lastResult: Signal<TData | undefined>`, `error: Signal<unknown>`, `status: Signal<MutationStatus>` (`'idle' | 'pending' | 'success' | 'error'`), plus `mutate(args): void` (fire-and-forget, never rejects), `mutateAsync(args): Promise<TData>` (rejects on error), and `reset(): void` (clears ref state back to `idle`). Zero-arg definitions omit `args` (`mutate()` / `mutateAsync()`).
  - `injectAction(def)` (injection context) returns `ActionRef<TArgs, TData>`: the same read-only signals (`isPending`, `lastResult`, `error`, `status`) and `reset(): void`, with `run(args): void` and `runAsync(args): Promise<TData>` (zero-arg overloads omit `args`).
  - `QueryRef<TData>` gains `invalidate(): void`, which invalidates the ref's current entry (refetching if active, queuing a Trailing Refetch if fetching, no-op if `SKIP`ped; if detached by cache `reset()`, re-attaches and fetches).
  - `injectGyro()` (injection context) returns `GyroHandle`: `{ invalidate(...tags: readonly Tag[]): void; reset(): void }`.
  - Exported types: `MutationContext`, `MutationDefinition`, `MutationRef`, `MutationStatus`, `ActionContext`, `ActionDefinition`, `ActionRef`, `ActionStatus`, `GyroHandle`.
  - Mocks: `PATCH /api/tasks/:id` accepts `{ title?: string; status?: 'open' | 'done' }` and returns `Task`, or `404` for an unknown id.
  - Demo: the `App` shell renders a persistent header showing open/done counts from `injectQuery(tasks.list)`; `TaskDetail` adds inline title and status editing backed by `tasks.update` (`defineMutation` invalidating `[taskTags.all(), taskTags.byId(id)]`) and a manual Refresh button wired to `task.invalidate()`.
- **Structure:**
  - `QueryEngine` stays the single internal root-scoped service, extended with tag invalidation (deduplicating entries matched by multiple tags in one pass, marking unsubscribed entries `stale`, refetching subscribed entries, and queuing at most one `pendingRefetch` Trailing Refetch per in-flight entry — skipped if the last subscriber leaves before settlement), `reset()`, and Setup Factory caches for mutations and actions.
  - `defineMutation`, `defineAction`, `injectMutation`, `injectAction` and `injectGyro` follow `defineQuery` / `injectQuery`'s thin-adapter pattern. Each mutation/action ref tracks an `activeCount` (driving `isPending`) and a monotonic `latestCallId` (gating `lastResult`, `error` and `status` writes so out-of-order responses never clobber newer calls and ref `reset()` ignores earlier in-flight settlements).
  - The demo's `ApiClient` adds `patch<T>(path, body, signal)`, and the task API module adds `update`.
- **Dependencies:** No runtime or dev dependencies are added. `ng-gyro` keeps `@angular/core` and `@angular/common` as its only peers and stays inside its existing 10 kB core `size-limit` budget.

## Testing Decisions

- **Seam 1, the public API in Vitest.** TestBed host components call `injectQuery`, `injectMutation`, `injectAction`, `injectGyro` and `ref.invalidate()` on definitions built with `defineQuery`, `defineMutation`, `defineAction` and `defineTag`, against `@gyro/mocks` through `msw/node` and controlled handlers for deterministic races: tag invalidation on success (deduped across overlapping tags), no invalidation on failure, unsubscribed stale-then-refetch, Trailing Refetch collapsing bursts and skipping when unsubscribed, overlapping mutation/action calls with out-of-order responses, component destroy mid-flight still invalidating, `ref.invalidate()` (including on `SKIP`), `gyro.invalidate(...)`, `gyro.reset()` (aborting in-flight fetches, detaching mounted refs to `idle` without refetch, suppressing pre-reset mutation invalidation, and clean recovery after reset), schema validation, per-injector isolation and SSR safety. Type inference is asserted with `expectTypeOf`. `QueryEngine` is never tested directly.
- **Seam 2, Playwright on the demo.** Open `/tasks/:id`, edit the task's title and toggle its status, assert the persistent header counts and detail view update live without navigating, navigate back to `/` and assert the updated task appears, and click the manual Refresh button (`ref.invalidate()`) to verify a fresh `GET`.
- **Prior art:** the existing `injectQuery` TestBed specs using `deferred` / controlled handlers and `vi.waitFor`, the shared `msw/node` setup failing unhandled requests, and the existing Playwright e2e spec asserting against `@gyro/mocks` seed tasks and recording `/api/` requests.

## Out of Scope

- The typed REST helper and `ng-gyro/rest`: Epic `3.3`. The demo's mutations continue using the demo's local `ApiClient` until then.
- `ng-gyro/testing` and the component harness: Epic 4.
- Polling, SSE and WS change channels, and the Coalescing Window (`coalesceMs`): Epic 5.
- `setQueryData`, the Optimistic Layer, optimistic rollback hooks and the Server Version Guard: Epics 5 and 6.
- Paginated queries and Sequential Cursor-Chain Revalidation: Epic 7.
- Automatic mutation retries, request queueing/serialization modes, or global mutation event hooks.
- Aborting in-flight mutations or actions on component destroy.
- A demo UI for `defineAction` or `reset()`; both are verified thoroughly in Vitest against MSW.

## Further Notes

- `QueryEngine` from `3.1` already maintains `tagIndex`, per-entry `AbortController`, and monotonic `serverVersion`; `3.2` extends it rather than replacing it.
- Design (`3.2`) will settle the exact trigger method names (`mutate`/`mutateAsync` vs `run`/`runAsync`), the imperative handle shape for tag `invalidate` and `reset()`, whether mutation/action `ctx` carries an `AbortSignal`, and whether refs expose a local state reset method.
