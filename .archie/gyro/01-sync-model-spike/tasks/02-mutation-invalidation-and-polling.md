# 02 — Add mutation invalidation, filtered tag granularity and polling

**Epic:** 1
**Status:** done
**Label:** ready-for-agent
**Blocked by:** #1
**Integration:** deferred to #7
**Builds:** Spike client `client.mutate` and `client.invalidate` wired to `defineMutation` tag invalidation; tag-to-query index supporting both coarse and fine-grained parameterized tags; query-level polling strategy plugged into the same invalidation primitive.

**Demoable outcome:** Mutating a task invalidates its detail query, affected list queries and summary count in one coordinated pass (making over-invalidation across filtered lists observable and measurable), while polled queries refresh on interval and stop polling when unsubscribed.

- [x] Running a task mutation updates the MSW task store and invalidates every subscribed query matching the mutation's declared tags (detail view, relevant lists and summary counts) in a single coordinated refetch pass.
- [x] Unsubscribed cached queries matching an invalidated tag are marked stale without triggering an immediate background network fetch.
- [x] Editing an open task's title demonstrates and measures the difference between coarse list tags and fine-grained filtered tags, confirming that fine-grained tags avoid refetching an unrelated completed-tasks list.
- [x] A query configured with a polling interval refreshes periodically while subscribed, coalesces with any already in-flight fetch for that query, and stops scheduling ticks once its last subscriber unsubscribes.
- [x] The structured timeline captures mutation triggers, invalidated tags, polling ticks and resulting refetches.

## Proof

_Built on:_ dd01cdabdd105b9d903e3bd4ad04fd99865e54b4

- Running a task mutation updates the MSW task store and invalidates every subscribed query matching the mutation's declared tags in a single coordinated refetch pass — test: `src/engine/client.spec.ts` › `mutates a task in MSW and invalidates matching subscribed queries in one coordinated refetch pass`, passing
- Unsubscribed cached queries matching an invalidated tag are marked stale without triggering an immediate background network fetch — test: `src/engine/client.spec.ts` › `marks unsubscribed cached queries stale on invalidation without triggering background fetches`, passing
- Editing an open task's title demonstrates and measures the difference between coarse list tags and fine-grained filtered tags, confirming that fine-grained tags avoid refetching an unrelated completed-tasks list — test: `src/engine/client.spec.ts` › `demonstrates coarse tag over-invalidation versus fine-grained filtered tags when editing an open task title`, passing
- A query configured with a polling interval refreshes periodically while subscribed, coalesces with any already in-flight fetch for that query, and stops scheduling ticks once its last subscriber unsubscribes — test: `src/engine/client.spec.ts` › `polls periodically while subscribed, coalesces with in-flight fetches, and stops polling on final unsubscribe`, passing
- The structured timeline captures mutation triggers, invalidated tags, polling ticks and resulting refetches — test: `src/engine/client.spec.ts` › `captures mutation triggers, invalidated tags, polling ticks and resulting refetches in the structured timeline`, passing
