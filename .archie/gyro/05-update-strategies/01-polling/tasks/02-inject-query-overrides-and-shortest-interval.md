# 02 — `injectQuery` overrides, reactive intervals, and shortest-interval sharing

**Epic:** 5.1
**Status:** todo
**Label:** ready-for-agent
**Blocked by:** #1
**Integration:** deferred to #4
**Builds:** Exported `QueryOptions` type on `ng-gyro`, `options?: QueryOptions` on both zero-arg and parameterized `injectQuery` overloads (static or reactive `pollIntervalMs`, `false` opt-out, `undefined` inheritance, `<= 0` / non-finite disabled), and per-subscriber interval tracking in `QueryEngine` (shortest active interval wins, unified `remaining = interval - (now - lastSettledAt)` scheduling on warm-entry joins and dynamic interval changes)

**Demoable outcome:** Components can enable, override, disable (`false`), or reactively update `pollIntervalMs` on zero-arg or parameterized `injectQuery` calls, with the shortest active interval winning across shared subscribers and immediately rescheduling or catching up as subscribers or intervals change.

- [ ] `ng-gyro` exports `QueryOptions` with `pollIntervalMs?: number | false | undefined | (() => number | false | undefined)`.
- [ ] Both zero-arg `injectQuery(def, options?)` and parameterized `injectQuery(def, args, options?)` (including zero-arg queries passing `SKIP`) accept `QueryOptions` with full TypeScript inference and no manual generics.
- [ ] Passing `pollIntervalMs: false` at `injectQuery` disables polling for that subscriber even when `defineQuery` specifies a default; passing `undefined` inherits the definition default; passing `<= 0` or non-finite values disables polling without throwing.
- [ ] Passing a reactive getter or signal for `pollIntervalMs` enables, disables, or updates that subscriber's cadence live without recreating the component or injection context.
- [ ] Across multiple active subscribers sharing the same Cache Entry, the shortest active interval wins; when the fastest subscriber unmounts, switches `args` / `SKIP`, or updates its reactive interval, the entry immediately recalculates to the next shortest active interval or stops polling if none remain.
- [ ] Joining a warm (already-settled) Cache Entry with polling enabled, or shortening the active interval, schedules the next tick using `remaining = interval - (now - lastSettledAt)`, refetching immediately when already overdue (`remaining <= 0`) and waiting only the remaining time otherwise.
- [ ] Core `ng-gyro` stays RxJS-free, zoneless, and within its 4 kB gzip size budget.
