# 02 — `injectQuery` overrides, reactive intervals, and shortest-interval sharing

**Epic:** 5.1
**Status:** done
**Label:** ready-for-agent
**Blocked by:** #1
**Integration:** deferred to #4
**Builds:** Exported `QueryOptions` type on `ng-gyro`, `options?: QueryOptions` on both zero-arg and parameterized `injectQuery` overloads (static or reactive `pollIntervalMs`, `false` opt-out, `undefined` inheritance, `<= 0` / non-finite disabled), and per-subscriber interval tracking in `QueryEngine` (shortest active interval wins, unified `remaining = interval - (now - lastSettledAt)` scheduling on warm-entry joins and dynamic interval changes)

**Demoable outcome:** Components can enable, override, disable (`false`), or reactively update `pollIntervalMs` on zero-arg or parameterized `injectQuery` calls, with the shortest active interval winning across shared subscribers and immediately rescheduling or catching up as subscribers or intervals change.

- [x] `ng-gyro` exports `QueryOptions` with `pollIntervalMs?: number | false | undefined | (() => number | false | undefined)`.
- [x] Both zero-arg `injectQuery(def, options?)` and parameterized `injectQuery(def, args, options?)` (including zero-arg queries passing `SKIP`) accept `QueryOptions` with full TypeScript inference and no manual generics.
- [x] Passing `pollIntervalMs: false` at `injectQuery` disables polling for that subscriber even when `defineQuery` specifies a default; passing `undefined` inherits the definition default; passing `<= 0` or non-finite values disables polling without throwing.
- [x] Passing a reactive getter or signal for `pollIntervalMs` enables, disables, or updates that subscriber's cadence live without recreating the component or injection context.
- [x] Across multiple active subscribers sharing the same Cache Entry, the shortest active interval wins; when the fastest subscriber unmounts, switches `args` / `SKIP`, or updates its reactive interval, the entry immediately recalculates to the next shortest active interval or stops polling if none remain.
- [x] Joining a warm (already-settled) Cache Entry with polling enabled, or shortening the active interval, schedules the next tick using `remaining = interval - (now - lastSettledAt)`, refetching immediately when already overdue (`remaining <= 0`) and waiting only the remaining time otherwise.
- [x] Core `ng-gyro` stays RxJS-free, zoneless, and within its 4 kB gzip size budget.

## Proof

_Built on:_ be6fe7ee7fbec9a66448e7eb1b8650a3ee5bdea0

- `ng-gyro` exports `QueryOptions` with `pollIntervalMs?: number | false | undefined | (() => number | false | undefined)` — test: `projects/ng-gyro/src/lib/polling.spec.ts` › `injectQuery polling overrides, reactive intervals, and shortest-interval sharing > exports QueryOptions and infers types for zero-arg, zero-arg with SKIP, and parameterized injectQuery calls with options` (and re-exported from `projects/ng-gyro/src/public-api.ts:22-28`), passing
- Both zero-arg and parameterized `injectQuery` overloads (including zero-arg with `SKIP`) accept `QueryOptions` with full TypeScript inference — test: `projects/ng-gyro/src/lib/polling.spec.ts` › `exports QueryOptions and infers types for zero-arg, zero-arg with SKIP, and parameterized injectQuery calls with options` & `enables polling via injectQuery options on both zero-arg and parameterized queries without a defineQuery default`, passing
- `false` disables even with default, `undefined` inherits default, and `<= 0` / non-finite disables without throwing — test: `projects/ng-gyro/src/lib/polling.spec.ts` › `disables polling with pollIntervalMs: false even when defineQuery sets a default`, `inherits defineQuery pollIntervalMs when injectQuery passes pollIntervalMs: undefined`, & `treats non-positive or non-finite pollIntervalMs (%s) at injectQuery as disabled even when defineQuery sets a default`, passing
- Reactive getter/signal `pollIntervalMs` enables, disables, and updates live without recreating component — test: `projects/ng-gyro/src/lib/polling.spec.ts` › `reacts live to a signal or getter pollIntervalMs to enable, disable, and change cadence without recreating the component`, passing
- Shortest active interval wins across shared subscribers and immediately recalculates on unmount, `args` / `SKIP` change, or reactive interval change — test: `projects/ng-gyro/src/lib/polling.spec.ts` › `uses the shortest active interval across multiple subscribers sharing a Cache Entry`, `immediately recalculates to the next shortest active interval (or stops polling) when the fastest subscriber unmounts`, `immediately recalculates the entry interval when the fastest subscriber switches args or moves to SKIP`, & `immediately recalculates the entry interval when the fastest subscriber slows or disables its reactive pollIntervalMs`, passing
- Joining a warm entry with polling enabled or shortening the active interval uses `remaining = interval - (now - lastSettledAt)` (overdue refetches immediately, otherwise waits remaining) — test: `projects/ng-gyro/src/lib/polling.spec.ts` › `schedules a remaining-time tick when joining a warm entry with polling enabled and not yet overdue`, `refetches immediately when joining a warm entry with polling enabled and already overdue`, & `waits only the remaining time when shortening the active interval before overdue, and refetches immediately when shortening makes it overdue`, passing
- Core `ng-gyro` stays RxJS-free, zoneless, and within its 4 kB gzip size budget — diff: `projects/ng-gyro/src/lib/query.ts`, `projects/ng-gyro/src/lib/inject-query.ts`, `projects/ng-gyro/src/lib/query-engine.ts`, `projects/ng-gyro/src/public-api.ts`, zero RxJS imports and `pnpm size` passes at 3.63 kB / 4 kB gzip · not driven: library-only Task with no UI surface
