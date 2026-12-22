# 03 — Hidden-tab pause and visible-tab catch-up

**Epic:** 5.1
**Status:** done
**Label:** ready-for-agent
**Blocked by:** #2
**Integration:** deferred to #4
**Builds:** Single root-level `visibilitychange` listener on Angular's `DOCUMENT` token in `QueryEngine` (skipped on SSR, cleaned up on root `DestroyRef.onDestroy`) pausing active poll timers while hidden and resuming subscribed polling entries on visible via `remaining = interval - (now - lastSettledAt)`

**Demoable outcome:** Active query polling pauses automatically while the browser tab is hidden, resumes on visible by waiting only the remaining time when not overdue or refetching immediately when overdue, cleans up its listener on root injector destruction, and never attaches listeners on SSR.

- [x] When `document.visibilityState` transitions to `'hidden'`, all active poll timers pause and no poll fetches fire while the tab remains hidden.
- [x] When `document.visibilityState` transitions back to `'visible'` before the active interval has elapsed since `lastSettledAt`, polling waits only the remaining time (`interval - (now - lastSettledAt)`) before the next tick.
- [x] When `document.visibilityState` transitions back to `'visible'` after the active interval has already elapsed since `lastSettledAt` (overdue), polling refetches immediately and resumes its fixed-delay cadence after settlement.
- [x] Non-polling queries are unaffected by visibility transitions (no general `refetchOnFocus`).
- [x] `QueryEngine` registers at most one `visibilitychange` listener per root injector on Angular's `DOCUMENT` token, removes it on root injector destruction, and registers no listener on the server platform (SSR).
- [x] Core `ng-gyro` stays RxJS-free, zoneless, and within its 4 kB gzip size budget.

## Proof

_Built on:_ 6a5e9f03c26b1c1556e7ab010501d3ab8894330a

- Transitioning `document.visibilityState` to `'hidden'` pauses all active poll timers and fires no poll fetches while hidden — test: `projects/ng-gyro/src/lib/polling.spec.ts` › `hidden-tab pause and visible-tab catch-up > pauses all active poll timers when document.visibilityState transitions to hidden and fires no poll fetches while hidden` & `does not schedule a poll timer when an in-flight fetch settles while the tab is hidden`, passing
- Transitioning back to `'visible'` before the interval has elapsed waits only `interval - (now - lastSettledAt)` — test: `projects/ng-gyro/src/lib/polling.spec.ts` › `hidden-tab pause and visible-tab catch-up > waits only the remaining time when returning to visible before the interval has elapsed since lastSettledAt`, passing
- Transitioning back to `'visible'` when overdue refetches immediately and resumes fixed-delay cadence after settlement — test: `projects/ng-gyro/src/lib/polling.spec.ts` › `hidden-tab pause and visible-tab catch-up > refetches immediately when returning to visible after the interval has elapsed (overdue) and resumes fixed-delay cadence after settlement`, passing
- Non-polling queries are unaffected by visibility transitions — test: `projects/ng-gyro/src/lib/polling.spec.ts` › `hidden-tab pause and visible-tab catch-up > leaves non-polling queries and pollIntervalMs: false queries unaffected by visibility transitions`, passing
- Single `visibilitychange` listener per root injector on `DOCUMENT`, removed on root destruction, skipped on SSR — test: `projects/ng-gyro/src/lib/polling.spec.ts` › `hidden-tab pause and visible-tab catch-up > registers at most one visibilitychange listener per root injector on DOCUMENT and removes it on root injector destruction` & `registers no visibilitychange listener on the server platform (SSR)`, passing
- Core `ng-gyro` stays RxJS-free, zoneless, and within its 4 kB gzip size budget — diff: `projects/ng-gyro/src/lib/query-engine.ts`, zero RxJS imports and `pnpm size` passes at 3.81 kB / 4 kB gzip · not driven: library-only Task with no UI surface
