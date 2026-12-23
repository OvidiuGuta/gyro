# 04 — Update by Typed Tag

**Epic:** 6
**Status:** todo
**Label:** ready-for-agent
**Blocked by:** #3
**Integration:** deferred to #8
**Builds:** `defineTag<TData>(name)`, `defineTag<TData, TArgs>(factory)`, `TypedTag<TData>`, `invalidationOnly(tag)`, the `tags` typing of `defineQuery`, `update(typedTag, fn)`, and the demo's tags as Typed Tags (User Stories 4, 5, 6, 7, 8, 9)

**Demoable outcome:** One `update(tag, fn)` reaches every cached query carrying that Typed Tag, and a query of another shape does not compile unless it marks the tag `invalidationOnly`.

- [ ] `defineTag<Task[]>('tasks')` and `defineTag<Task, [id: string]>(...)` give Typed Tags, and `update` on them infers `fn`'s data with no generics or casts at the call.
- [ ] `update(tag, fn)` changes every cached entry carrying the tag, across query definitions, with zero requests.
- [ ] A query that carries a Typed Tag but caches a different or wider shape does not compile, with static tags, a tags resolver and a Setup Factory alike.
- [ ] A query's data type from a schema is the one checked against the tag.
- [ ] A join carrying `invalidationOnly(tag)` compiles, is refetched when the tag is invalidated, and is never changed by `update(tag, fn)`.
- [ ] `update` on a plain tag or on an invalidation-only tag does not compile.
- [ ] Plain tags and existing definitions compile and invalidate exactly as before, and Typed Tags work in `invalidates`, `invalidate` and `reconnectTags`.
- [ ] The demo's task tags are Typed Tags, and its WebSocket push updates the detail page through one.
