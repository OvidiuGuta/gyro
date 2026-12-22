# Polling

**Status:** ready-for-review

Interval polling for queries, with optional `defineQuery` defaults, `injectQuery` overrides (shortest active interval wins), non-trailing in-flight coalescing, and automatic pause/resume when the tab is hidden.

## Decisions

- `injectQuery` options accept a static or reactive `pollIntervalMs` (`number | false | undefined | (() => number | false | undefined)`), where `false` disables a `defineQuery` default, `undefined` inherits it, and `<= 0` or non-finite values are treated as disabled.
- Polling uses fixed-delay cadence measured from the last fetch settlement, resetting whenever any fetch settles (polling, mutation invalidation, or manual `invalidate()`).
- Fetch or schema validation errors keep polling on the same interval so queries self-heal automatically.
- Hidden-tab pause/resume tracks the last settlement timestamp: on returning to visible, polling waits the remaining time (`interval - (now - lastSettledAt)`) and refetches immediately if overdue.
- `gyro.5.1` is library-only, verified in Vitest with fake timers and simulated `visibilitychange` (no demo app or Playwright changes).
