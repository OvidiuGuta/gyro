# Mutations and actions

**Status:** ready-for-review

The write path: `defineMutation` and `defineAction`, `injectMutation` and `injectAction`, tag invalidation with the trailing refetch, and `ref.invalidate()`, tag `invalidate` and `reset()`. The demo edits a task and every view showing it refreshes.

## Decisions

- Mutations settle as soon as their handler succeeds; tag invalidation triggers active query refetches in the background without holding the mutation open.
- Mutation and action refs expose both a fire-and-forget trigger (errors captured on the ref, never rejects) and an async trigger returning `Promise<TResult>` that rejects on error.
- Overlapping calls on a mutation or action ref run concurrently; `lastResult`, `error` and `status` follow only the latest-started call, and `isPending` stays true until all in-flight calls settle.
- Destroying a component while a mutation or action is in flight lets the call finish and still invalidate tags on success.
- `reset()` drops all cache entries and aborts in-flight query fetches; mounted refs reset to empty (`idle`) and do not automatically refetch.
- The demo adds task editing (title and status), a persistent header summary driven by `tasks.list` so edits visibly refresh live views, and a manual refresh (`ref.invalidate()`).
