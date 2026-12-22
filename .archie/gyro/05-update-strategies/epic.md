# Update strategies

Configurable query freshness beyond onMutation: interval polling, and transport-agnostic realtime change channels that invalidate tags or write the cache directly.

## Decisions

- Realtime change channels are a transport-agnostic primitive in core `ng-gyro` (no `ng-gyro/sse` or `ng-gyro/ws` entry points); the app owns connections and wire protocols and maps events to tag invalidations or cache writes (ADR-0008).
- Channels are app-wide, one multiplexed connection per channel registered at the root (skipped in SSR).
- Channels expose a built-in reconnect signal; on reconnect, Gyro invalidates the channel's configured tags or all active subscribed queries through the coalesced, trailing-refetch path.
- Direct cache writes (`setQueryData`) land in this Epic — available both inside channel handlers and on `injectGyro()` — targeted by single `(query, args)` with full type inference, leaving multi-entry list-patching helpers for Epic 6.
- Polling accepts an optional default interval on `defineQuery`, overridable or disableable at `injectQuery`, with the shortest active interval winning across subscribers.
- Polling pauses while the browser tab is hidden and resumes when visible (catching up if overdue); general `refetchOnFocus` and `refetchOnReconnect` for non-polling queries stay out of scope.
- `ng-gyro/testing` intercepts registered channels under `provideGyroTesting` (preserving strict isolation) and lets tests emit fake events and reconnects.

## Children

1. `01-polling` — query interval polling with `defineQuery` defaults, `injectQuery` overrides, non-trailing coalescing, and hidden-tab pause/resume.
2. `02-change-channels` — root-registered transport-agnostic change channels, coalesced invalidation, reconnect catch-up, `setQueryData`, `ng-gyro/testing` channel faking, and SSE/WS demo + Playwright proof.
