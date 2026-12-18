# 02 — Add mutation invalidation, filtered tag granularity and polling

**Epic:** 1
**Status:** todo
**Label:** ready-for-agent
**Blocked by:** #1
**Integration:** deferred to #7
**Builds:** Spike client `client.mutate` and `client.invalidate` wired to `defineMutation` tag invalidation; tag-to-query index supporting both coarse and fine-grained parameterized tags; query-level polling strategy plugged into the same invalidation primitive.

**Demoable outcome:** Mutating a task invalidates its detail query, affected list queries and summary count in one coordinated pass (making over-invalidation across filtered lists observable and measurable), while polled queries refresh on interval and stop polling when unsubscribed.

- [ ] Running a task mutation updates the MSW task store and invalidates every subscribed query matching the mutation's declared tags (detail view, relevant lists and summary counts) in a single coordinated refetch pass.
- [ ] Unsubscribed cached queries matching an invalidated tag are marked stale without triggering an immediate background network fetch.
- [ ] Editing an open task's title demonstrates and measures the difference between coarse list tags and fine-grained filtered tags, confirming that fine-grained tags avoid refetching an unrelated completed-tasks list.
- [ ] A query configured with a polling interval refreshes periodically while subscribed, coalesces with any already in-flight fetch for that query, and stops scheduling ticks once its last subscriber unsubscribes.
- [ ] The structured timeline captures mutation triggers, invalidated tags, polling ticks and resulting refetches.
