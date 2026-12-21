# 01 — Subscribable handlers and tightened core budget

**Epic:** 3.3
**Status:** todo
**Label:** ready-for-agent
**Blocked by:** None — can start immediately
**Integration:** deferred to #3
**Builds:** Structural `Subscribable<T>` handler return support across `defineQuery`, `defineMutation` and `defineAction`, the shared internal `Subscribable`-to-`Promise` bridge with first-value semantics and `AbortSignal` unsubscription, and the tightened `4 kB` core `size-limit` budget.

**Demoable outcome:** Any `defineQuery`, `defineMutation` or `defineAction` Handler can return a `Subscribable<T>` (such as an Angular `HttpClient` Observable) or a `Promise<T>` with identical type inference, optional Standard Schema validation, first-value settlement, and automatic unsubscription on abort — with zero `rxjs` imports and core `ng-gyro` passing a `4 kB` gzipped `size-limit` budget.

- [ ] `defineQuery`, `defineMutation` and `defineAction` accept Handlers returning either a `Promise<T>` or a structural `Subscribable<T>`, inferring `TData` identically from both and validating emitted values through an optional Standard Schema (`schema`) whose output type drives `TData`.
- [ ] `Subscribable` remains internal (not exported from `ng-gyro`), and `ng-gyro` adds no new public exports, no `rxjs` imports, and no `@angular/common/http` imports.
- [ ] A `Subscribable<T>` resolves on its first `next` emission and unsubscribes immediately — both for asynchronous emissions and for synchronous emissions occurring inside `.subscribe()` — without leaking multi-emission subscriptions.
- [ ] A `Subscribable<T>` that completes without emitting rejects with an `Error`, and a `Subscribable<T>` that emits an error rejects with that exact error value untouched.
- [ ] Aborting `ctx.signal` (on query cancellation or `reset()`) immediately unsubscribes an in-flight `Subscribable<T>`, and an already-aborted `ctx.signal` rejects without calling `.subscribe()`.
- [ ] Existing `Promise<T>`-returning Handlers continue working unchanged, and core `ng-gyro` passes `size-limit` under the tightened `4 kB` gzipped budget.
