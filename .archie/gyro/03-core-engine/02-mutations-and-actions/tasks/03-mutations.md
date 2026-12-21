# 03 — Mutations (defineMutation and injectMutation)

**Epic:** 3.2
**Status:** todo
**Label:** ready-for-agent
**Blocked by:** #1, #2
**Integration:** deferred to #6
**Builds:** `defineMutation`, `injectMutation`, `MutationContext`, `MutationDefinition`, `MutationRef`, `MutationStatus`, Setup Factory caching for mutations, result Standard Schema validation, concurrent latest-started tracking, and `reset()` abort + post-reset invalidation suppression.

**Demoable outcome:** Components run typed `defineMutation` definitions through `injectMutation` (`mutate`, `mutateAsync`, `reset`, `isPending`, `lastResult`, `error`, `status`), triggering background tag invalidation on success without holding the mutation open and staying race-safe under overlapping calls, component destruction, and `reset()`.

- [ ] `defineMutation` wraps any async Handler `(args, ctx)` with `ctx.signal`, infers args and result types (including zero-arg mutations when the first parameter is untyped), supports an optional Setup Factory run lazily once per root injector, and supports an optional Standard Schema on the result (failing with `SchemaValidationError` and inferring the validated output type).
- [ ] `defineMutation` accepts `invalidates` as a static list of Tags or a typed function `(args, result) => Tag[]`, triggering tag invalidation on success and never invalidating when the Handler throws or the schema fails.
- [ ] `injectMutation` returns read-only signals (`isPending`, `lastResult`, `error`, `status`), fire-and-forget `mutate` (errors captured on the ref with no unhandled promise rejection), rejecting `mutateAsync` returning `Promise<TData>`, and `reset()` clearing ref state back to `idle`.
- [ ] A successful mutation settles (`isPending` and `mutateAsync`) as soon as its Handler and schema succeed, without waiting for invalidated queries to finish refetching.
- [ ] Overlapping calls on the same `MutationRef` run concurrently; `lastResult`, `error` and `status` reflect only the latest-started call, `isPending` stays `true` until every in-flight call settles, and calling ref `reset()` prevents earlier in-flight settlements from overwriting the cleared state.
- [ ] Destroying the component holding `injectMutation` while a call is in flight does not abort the call; it runs to completion and still invalidates tags on success.
- [ ] Calling `injectGyro().reset()` aborts in-flight mutations via `ctx.signal` and suppresses tag invalidation from any mutation that started before `reset()`.
- [ ] Mutations remain isolated per root injector, SSR-safe, free of RxJS, and within the core size budget.
