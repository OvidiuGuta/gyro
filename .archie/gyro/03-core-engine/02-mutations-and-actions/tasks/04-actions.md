# 04 — Actions (defineAction and injectAction)

**Epic:** 3.2
**Status:** todo
**Label:** ready-for-agent
**Blocked by:** #3
**Integration:** deferred to #6
**Builds:** `defineAction`, `injectAction`, `ActionContext`, `ActionDefinition`, `ActionRef`, and `ActionStatus`.

**Demoable outcome:** Components run cache-free one-off `defineAction` definitions through `injectAction` (`run`, `runAsync`, `reset`, `isPending`, `lastResult`, `error`, `status`) with inferred args and result, optional Setup Factory and result Standard Schema, concurrent latest-started tracking, survival across component destroy, and `reset()` abort — without touching the cache or tags.

- [ ] `defineAction` wraps any async Handler `(args, ctx)` with `ctx.signal`, infers args and result types (including zero-arg actions), supports an optional Setup Factory run lazily once per root injector, and supports an optional Standard Schema on the result (`SchemaValidationError` on failure).
- [ ] `defineAction` accepts no `invalidates` or tag configuration and never reads, writes, or invalidates any Cache Entry.
- [ ] `injectAction` returns read-only signals (`isPending`, `lastResult`, `error`, `status`), fire-and-forget `run` (errors captured on the ref with no unhandled promise rejection), rejecting `runAsync` returning `Promise<TData>`, and `reset()` clearing ref state back to `idle`.
- [ ] Overlapping calls on the same `ActionRef` run concurrently with latest-started tracking for `lastResult`, `error` and `status`, `isPending` true until all in-flight calls settle, and ref `reset()` ignoring earlier settlements.
- [ ] Destroying the component holding `injectAction` mid-flight lets the action finish; calling `injectGyro().reset()` aborts in-flight actions via `ctx.signal`.
- [ ] Actions remain isolated per root injector, SSR-safe, free of RxJS, and within the core size budget.
