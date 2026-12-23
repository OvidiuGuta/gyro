# 04 — Update by Typed Tag

**Epic:** 6
**Status:** done
**Label:** ready-for-agent
**Blocked by:** #3
**Integration:** deferred to #8
**Builds:** `defineTag<TData>(name)`, `defineTag<TData, TArgs>(factory)`, `TypedTag<TData>`, `invalidationOnly(tag)`, the `tags` typing of `defineQuery`, `update(typedTag, fn)`, and the demo's tags as Typed Tags (User Stories 4, 5, 6, 7, 8, 9)

**Demoable outcome:** One `update(tag, fn)` reaches every cached query carrying that Typed Tag, and a query of another shape does not compile unless it marks the tag `invalidationOnly`.

- [x] `defineTag<Task[]>('tasks')` and `defineTag<Task, [id: string]>(...)` give Typed Tags, and `update` on them infers `fn`'s data with no generics or casts at the call.
- [x] `update(tag, fn)` changes every cached entry carrying the tag, across query definitions, with zero requests.
- [x] A query that carries a Typed Tag but caches a different or wider shape does not compile, with static tags, a tags resolver and a Setup Factory alike. One exception, amended in review: an extra optional field inside a `Map`'s or `Set`'s values compiles.
- [x] A query's data type from a schema is the one checked against the tag.
- [x] A join carrying `invalidationOnly(tag)` compiles, is refetched when the tag is invalidated, and is never changed by `update(tag, fn)`.
- [x] `update` on a plain tag or on an invalidation-only tag does not compile.
- [x] Plain tags and existing definitions compile and invalidate exactly as before, and Typed Tags work in `invalidates`, `invalidate` and `reconnectTags`.
- [x] The demo's task tags are Typed Tags, and its WebSocket push updates the detail page through one.

## Proof

_Built on:_ 2166c11c5e615e7b2e7cd4215c0eb55c33181130

Library specs are in `projects/ng-gyro/src/lib/`. Compile-time rejections are `@ts-expect-error` lines held by the typecheck gate.

- `defineTag` gives Typed Tags and `update` infers `fn`'s data — test: `tag.spec.ts` › `defineTag with a data type > builds Typed Tags from a name or from typed arguments`; `inject-gyro.spec.ts` › `injectGyro().update by Typed Tag > infers the data and return type of the update function from the tag`, passing
- `update(tag, fn)` changes every entry carrying the tag, across definitions, zero requests — test: `inject-gyro.spec.ts` › `injectGyro().update by Typed Tag > changes every cached entry carrying the tag, across query definitions, at once and with no request`, passing
- A different or wider shape does not compile, with static tags, a resolver and a Setup Factory — test: `inject-query.spec.ts` › `defineQuery with Typed Tags > rejects a Typed Tag on a query caching another shape`, `rejects a Typed Tag on a query caching a wider or narrower shape`, `rejects the mismatch when a plain or an invalidation-only tag sits beside it`, and, since the review fixes, `rejects a Typed Tag on a query caching an optional field more or less, at any depth`, passing. The `Map` and `Set` exception is named in the comment on `AllFields` in `tag.ts`
- The schema's data type is the one checked — test: `inject-query.spec.ts` › `defineQuery with Typed Tags > checks the tag against a schema's output, not the handler's result`, passing
- A join with `invalidationOnly(tag)` compiles, is refetched, is never updated — test: `inject-query.spec.ts` › `accepts a Typed Tag marked invalidation only on a query of any shape`; `inject-gyro.spec.ts` › `refetches a join carrying the tag as invalidation only when the tag is invalidated, and never updates it`, passing
- `update` on a plain or invalidation-only tag does not compile — test: `inject-gyro.spec.ts` › `injectGyro().update by Typed Tag > infers the data and return type of the update function from the tag`, passing
- Plain tags behave as before; Typed Tags work in `invalidates`, `invalidate`, `reconnectTags` — test: the earlier specs unchanged in body; `inject-mutation.spec.ts` › `invalidates Typed Tags on success, from a list or a resolver, refetching a join that carries one as invalidation only`; `channel.spec.ts` › `accepts Typed Tags as reconnectTags, refetching a join that carries one as invalidation only`, passing
- The demo's task tags are Typed Tags and its push updates the detail through one — test: `projects/demo/src/app/tasks/tasks.channels.spec.ts` › `updates any cached query carrying the pushed task's Typed Tag`; `e2e/realtime.spec.ts` › `WebSocket push updates header counts, detail, and list views with zero extra GET requests`, passing · diff: `projects/demo/src/app/tasks/task-tags.ts:6`
