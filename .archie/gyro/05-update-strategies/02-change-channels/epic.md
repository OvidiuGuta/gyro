# Change channels

**Status:** ready-for-review

Transport-agnostic, root-registered Change Channels in core `ng-gyro` with subscriber-gated lifecycle, fixed-window coalesced tag invalidation, built-in reconnect catch-up, race-safe direct cache writes (`setQueryData`), strict `ng-gyro/testing` channel faking, and real SSE/WS proof in the demo and Playwright against MSW.

## Decisions

- Channels are defined with `defineChannel` (ADR-0004 module export with optional Setup Factory, root-registered) and split transport `connect({ emit, reconnect }) => cleanup` from `onEvent(event, ctx)` so `provideGyroTesting` intercepts only `connect` while exercising real event mapping.
- Queries remain REST-backed (no push-only / WS-as-data queries in v1); apps may register zero, one, or multiple channels.
- Registered channels connect on the first active query subscriber (skipped in SSR), stay connected across route transitions until root destroy, and disconnect on `injectGyro().reset()` (cancelling pending coalesced bursts and reconnecting when the next subscriber mounts).
- Channel `ctx.invalidate(...)` coalesces tags in a fixed batch window (`coalesceMs`, default `50` ms per channel; `0` flushes immediately), while `ctx.setQueryData(...)` applies synchronously and immediately.
- Signaling `reconnect()` invalidates the channel's optional `reconnectTags` — or all cached entries when omitted (refetching active subscribers and marking unsubscribed entries `stale` with zero background fetches) — through the coalesced trailing-refetch path.
- `setQueryData` (on channel `ctx` and `injectGyro()`) accepts a typed `TData` value or updater `(prev: TData | undefined) => TData | undefined`; non-`undefined` results seed cold entries (as idle entries subject to `maxIdleEntries`), and an updater returning `undefined` is a no-op.
- `setQueryData` runs synchronously without re-running `query.schema`, aborts and supersedes any older in-flight fetch (ignoring its settlement, clearing `stale`/`error`/`pendingRefetch`, setting `status: 'success'`, bumping `serverVersion`, and resetting active poll timers).
- `provideGyroTesting` intercepts every registered channel's `connect`; `GyroTestingController` exposes strict controls to emit typed events, trigger reconnects, and inspect connected state (throwing if unregistered or disconnected), with no separate standalone `testChannel` helper.
- The demo app wires real `EventSource` (SSE invalidation, 10x burst coalescing, drop/reconnect catch-up) and `WebSocket` (direct `setQueryData` push with zero extra GET refetches) against MSW, driven by visible simulation controls in the demo UI that Playwright exercises end to end.
