# Cache updates target entries by query definition or by typed tag

A Cache Update (ADR-0010) reaches many cache entries in one call, in one of two ways: a function on a query definition, run on each of its cached entries whatever their data shape, or a function on a Typed Tag, run on every entry that carries it. Queries sharing a tag can cache different shapes (a `Task` and a client-side join `{ task, assignee }`), so a tag may declare the data it stands for, and the compiler rejects a query that carries it with a different shape unless the query marks the tag as invalidation only. We chose this over an untyped tag updater and over an automatic field merge, because both write a wrong shape into a join with no compile error. Sharpens the "tag- or predicate-based helper" ADR-0001 left to Epic 6. Decided while scoping Epic 6, 2026-12-23.

## Consequences

- Plain tags keep working for invalidation, but cannot target a Cache Update.
- A join with no update of its own shows its old value until the refetch, never a corrupted one.
- Adding a data type to an existing tag can break the build of queries that carry it with another shape; that is the intent.
- The data type must match exactly, because an update both reads and returns it. A detail query carries a `Task` tag and a list query a `Task[]` tag, so one record is updated with one call for itself and one for its lists.
- A query of another shape wraps the tag, `invalidationOnly(taskTags.byId(id))`. The marker exists at runtime too, so an update skips the entry. Plain tags and matching queries never need it.
- Tag arguments are written as a type argument, `defineTag<Task, [id: string]>(...)`, because TypeScript cannot infer them once the data type is given. We chose this over a curried `defineTag<Task>()(...)`, which adds runtime code and a second call style.
