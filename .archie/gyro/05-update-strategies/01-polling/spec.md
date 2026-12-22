# Spec: Polling

**Epic:** 5.1

## Problem Statement

Queries in `ng-gyro` currently stay fresh only through mutation-driven tag Invalidation or manual `ref.invalidate()` calls. Views that display backend state changed by external actors or background jobs have no built-in way to refresh on a schedule without hand-rolling `setInterval` timers, duplicating requests across components, leaking background fetches when views unmount or tabs are hidden, or racing with in-flight mutation refetches.

## Solution

`ng-gyro` adds built-in interval polling to queries through `defineQuery` and `injectQuery`:

- A Query Definition can declare an optional default `pollIntervalMs`.
- Any `injectQuery` call (zero-arg or parameterized) can pass an options object with a static or reactive `pollIntervalMs` (`number | false | undefined | (() => number | false | undefined)`) to set, override, dynamically change, or disable (`false`) polling for that subscriber.
- Across all active subscribers sharing a Cache Entry, the shortest active interval wins and updates live as subscribers join, leave, change args, or change their reactive interval.
- Polling uses a fixed-delay cadence measured from the last fetch settlement, resetting whenever any fetch settles (polling, mutation invalidation, or manual `invalidate()`), with non-trailing coalescing whenever a fetch is already in flight.
- Fetch and schema validation errors keep polling on the same interval so queries self-heal automatically.
- Timers stop immediately when active subscribers drop to zero, on `injectGyro().reset()`, or while the browser tab is hidden, and never run on the server (SSR). When the tab returns to visible, polling waits only the remaining time since the last settlement (`interval - (now - lastSettledAt)`) and refetches immediately if overdue.

## User Stories

1. As an application developer, I want to configure an optional default `pollIntervalMs` on `defineQuery`, so that any component reading that query automatically stays fresh on a shared schedule.
2. As an application developer, I want to pass an options object with `pollIntervalMs` to `injectQuery` for both zero-arg and parameterized queries, so that a specific view can enable polling on a query without a default or override its default interval.
3. As an application developer, I want to pass a reactive getter or signal for `pollIntervalMs` at `injectQuery`, so that a component can toggle polling on/off or change its cadence dynamically (for example, polling fast while a job is running and stopping once it finishes) without tearing down the component.
4. As an application developer, I want to pass `pollIntervalMs: false` at `injectQuery` to disable a `defineQuery` default for that subscriber, and `undefined` to inherit the default, so that opt-out and inheritance are explicit and unambiguous.
5. As an application developer, I want non-positive (`<= 0`) or non-finite (`NaN`, `Infinity`) `pollIntervalMs` values on `defineQuery` or `injectQuery` to be treated as disabled rather than throwing or spinning a tight timer loop, so that reactive expressions cannot crash the app or flood the backend.
6. As an application developer, I want the shortest active interval across all subscribers of the same Cache Entry to win, so that a view needing faster freshness drives the shared entry without duplicating requests for slower subscribers.
7. As an application developer, I want the effective poll interval of a Cache Entry to recalculate immediately when subscribers mount, unmount, switch `args` (including to or from `SKIP`), or change their reactive `pollIntervalMs`, so that leaving a fast-polling view drops back to a slower subscriber's interval or stops polling altogether.
8. As an application developer, I want polling to use a fixed-delay cadence measured from the last fetch settlement, so that slow backend responses never pile up overlapping requests.
9. As an application developer, I want any completed fetch on the Cache Entry (whether triggered by polling, mutation tag Invalidation, or manual `invalidate()`) to reset the poll countdown, so that a fresh mutation refetch is not immediately followed by a redundant poll.
10. As an application developer, I want a poll tick that arrives while a fetch is already in flight to coalesce without queueing a Trailing Refetch, so that polling never triggers back-to-back duplicate fetches (ADR-0001).
11. As an application developer, I want polling to continue on the same interval after a fetch or Standard Schema validation error, so that queries recover automatically once the backend or payload is healthy again.
12. As an application developer, I want the poll timer for a Cache Entry to stop immediately when its active subscriber count drops to zero, so that unsubscribed entries never issue background network requests.
13. As an application developer, I want `injectGyro().reset()` (and entry eviction) to stop all active poll timers immediately, so that logging out or resetting the cache never fires post-reset poll requests.
14. As an application developer, I want polling to pause automatically while the browser tab is hidden (`document.visibilityState === 'hidden'`), so that background tabs do not waste network or battery.
15. As an application developer, I want polling to resume automatically when the browser tab becomes visible again — refetching immediately if overdue (`now - lastSettledAt >= interval`) or waiting only the remaining time (`interval - (now - lastSettledAt)`) if not yet overdue — so that returning users see fresh data promptly without unnecessary extra fetches.
16. As an application developer, I want polling to be a complete no-op on the server platform (SSR), registering no timers or browser visibility listeners, so that server rendering never hangs or leaks handles.
17. As a component test author, I want polled queries to work seamlessly with `ng-gyro/testing` (`provideGyroTesting` and `GyroTestingController`) under Vitest fake timers, so that I can test polling components deterministically without real timers or network calls.
18. As a library author, I want polling to stay RxJS-free, zoneless, and keep the core `ng-gyro` entry point within its 4 kB gzip size budget.

## Implementation Decisions

- **Data:** Nothing persists; all polling state lives in memory inside `QueryEngine` and each `CacheEntry`:
  - Per-`CacheEntry` map of active subscriber tokens to their effective positive finite interval (or `undefined` when that subscriber is not polling), from which the entry's effective interval is the minimum active value across subscribers.
  - Per-`CacheEntry` `lastSettledAt` timestamp (`Date.now()`, recorded when any fetch settles — success or error) and active `setTimeout` timer handle.
  - Root-level tracking of subscribed entries with active polling so visibility transitions can pause and resume them in one pass without per-entry DOM listeners.
- **Contract:**
  - `defineQuery` config adds optional `readonly pollIntervalMs?: number` (available in both direct config objects and Setup Factories). Non-positive (`<= 0`) or non-finite (`NaN`, `Infinity`) values normalize to `undefined` (disabled).
  - Primary `ng-gyro` entry point exports `QueryOptions`: `{ readonly pollIntervalMs?: number | false | undefined | (() => number | false | undefined) }`.
  - `injectQuery` adds `options?: QueryOptions` to both overloads:
    - Zero-arg: `injectQuery<TData>(def: QueryDefinition<void, TData>, options?: QueryOptions): QueryRef<TData>`
    - Parameterized (and zero-arg with `SKIP`): `injectQuery<TArgs, TData>(def: QueryDefinition<TArgs, TData>, args: () => NoInfer<TArgs> | typeof SKIP, options?: QueryOptions): QueryRef<TData>`
    - Runtime distinguishes `args` vs `options` via `typeof secondArg === 'function'`.
  - Subscriber interval resolution: `false` disables polling (even if `defineQuery` set a default), `undefined` inherits `defineQuery`'s `pollIntervalMs`, and any `<= 0` or non-finite number is treated as disabled.
- **Structure:**
  - `injectQuery` creates a stable subscriber token per ref and evaluates reactive `pollIntervalMs` (calling it inside its `effect` when it is a function) alongside `entry()`, syncing both entry subscription and that subscriber's effective interval into `QueryEngine` and removing both on `DestroyRef` or entry change.
  - `QueryEngine` computes each `CacheEntry`'s effective interval as the shortest active subscriber interval and schedules polling with one unified rule: when subscribed, not fetching, not evicted, not server, and tab is visible (`document.visibilityState !== 'hidden'`), compute `remaining = interval - (now - lastSettledAt)`; if `remaining <= 0` fetch immediately, otherwise schedule a single `setTimeout` for `remaining`.
  - Any fetch settlement (polling, mutation tag Invalidation, or manual `invalidate()`, whether success or error) updates `lastSettledAt = Date.now()` and reschedules the entry's poll timer. If a poll tick fires while `isFetching()` is true, it coalesces non-trailing (never setting `pendingRefetch`).
  - Dropping to zero subscribers, `evict()`, or `reset()` clears the entry's poll timer immediately.
  - `QueryEngine` injects Angular's `DOCUMENT` token (`@angular/common`) and registers a single `visibilitychange` listener on the root injector (only when `!isServer`, cleaned up via `DestroyRef.onDestroy`). On `hidden`, all active poll timers are cleared; on `visible`, all subscribed polling entries re-run the unified scheduling rule.
- **Dependencies:** Zero new runtime or dev dependencies (`DOCUMENT` comes from `@angular/common`, already a peer dependency). Core `ng-gyro` stays RxJS-free, zoneless, and within its 4 kB gzip `size-limit` budget.

## Testing Decisions

- **Seam 1, `ng-gyro` and `ng-gyro/testing` public APIs in Vitest.** `TestBed` host-component specs drive `defineQuery`, `injectQuery`, `injectMutation`, `injectGyro`, `SKIP`, and `ng-gyro/testing` (`provideGyroTesting`, `GyroTestingController`) under Vitest fake timers (`vi.useFakeTimers()` / `vi.advanceTimersByTimeAsync()`) and `DOCUMENT` `visibilitychange` events to prove: `defineQuery` default `pollIntervalMs` (direct and Setup Factory), zero-arg and parameterized `injectQuery` static and reactive `pollIntervalMs`, `false` opt-out, `undefined` inheritance, `<= 0` / `NaN` / `Infinity` disablement, multi-subscriber shortest-interval winning and live recalculation on mount/unmount/args/`SKIP`/reactive changes, fixed-delay cadence reset on mutation invalidation and manual `invalidate()`, warm-entry join and interval shortening via `remaining = interval - (now - lastSettledAt)`, non-trailing in-flight coalescing, self-healing after fetch and `SchemaValidationError` failures, immediate timer teardown at zero subscribers and on `injectGyro().reset()`, hidden-tab pause and visible-tab resume (both overdue immediate catch-up and not-overdue remaining-time wait), SSR safety (`PLATFORM_ID: 'server'`), and `provideGyroTesting` + `GyroTestingController` compatibility. Type inference is verified with `expectTypeOf`, and the 4 kB gzip budget is verified with `pnpm size`. `QueryEngine` is never tested directly.
- **Prior art:** existing `injectQuery` `TestBed` host-component specs (`controlledQuery`, `mount`, `mountWithArgs`, `expectTypeOf`, `PLATFORM_ID` server tests) and `ng-gyro/testing` component harness specs.

## Out of Scope

- Realtime change channels (SSE/WS), `setQueryData`, and channel testing helpers (Epic `5.2`).
- General `refetchOnFocus` or `refetchOnReconnect` behavior for non-polling queries.
- Exponential backoff, jitter, or configurable retry-on-error policies for failed polls.
- Demo app UI changes or Playwright e2e specs (`5.1` is library-only; live sync demo and Playwright proof belong to `5.2`).

## Further Notes

- Non-trailing coalescing and immediate timer shutdown at zero subscribers implement ADR-0001's polling amendment.
- `CONTEXT.md` already names `pollIntervalMs` on `defineQuery`.
- `/archie-design` will settle the exact `injectQuery` overload signatures, how subscriber intervals and settlement timestamps are tracked inside `QueryEngine`, how visibility listeners are managed across the root injector, and the Vitest test seams.
