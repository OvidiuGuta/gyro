# 03 — Hidden-tab pause and visible-tab catch-up

**Epic:** 5.1
**Status:** todo
**Label:** ready-for-agent
**Blocked by:** #2
**Integration:** deferred to #4
**Builds:** Single root-level `visibilitychange` listener on Angular's `DOCUMENT` token in `QueryEngine` (skipped on SSR, cleaned up on root `DestroyRef.onDestroy`) pausing active poll timers while hidden and resuming subscribed polling entries on visible via `remaining = interval - (now - lastSettledAt)`

**Demoable outcome:** Active query polling pauses automatically while the browser tab is hidden, resumes on visible by waiting only the remaining time when not overdue or refetching immediately when overdue, cleans up its listener on root injector destruction, and never attaches listeners on SSR.

- [ ] When `document.visibilityState` transitions to `'hidden'`, all active poll timers pause and no poll fetches fire while the tab remains hidden.
- [ ] When `document.visibilityState` transitions back to `'visible'` before the active interval has elapsed since `lastSettledAt`, polling waits only the remaining time (`interval - (now - lastSettledAt)`) before the next tick.
- [ ] When `document.visibilityState` transitions back to `'visible'` after the active interval has already elapsed since `lastSettledAt` (overdue), polling refetches immediately and resumes its fixed-delay cadence after settlement.
- [ ] Non-polling queries are unaffected by visibility transitions (no general `refetchOnFocus`).
- [ ] `QueryEngine` registers at most one `visibilitychange` listener per root injector on Angular's `DOCUMENT` token, removes it on root injector destruction, and registers no listener on the server platform (SSR).
- [ ] Core `ng-gyro` stays RxJS-free, zoneless, and within its 4 kB gzip size budget.
