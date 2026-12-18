# 04 — Add optimistic updates with rollback under concurrent refetch and SSE races

**Epic:** 1
**Status:** todo
**Label:** ready-for-agent
**Blocked by:** #3
**Integration:** deferred to #7
**Builds:** Optimistic update and rollback hooks on `defineMutation` and the spike client; cache concurrency/version guards preventing failed optimistic writes, overlapping in-flight refetches and incoming SSE invalidations from corrupting settled cache state.

**Demoable outcome:** A mutation applies an optimistic local update immediately, rolls back cleanly if the server rejects it, and settles on the latest authoritative server state even when an in-flight refetch or SSE invalidation overlaps the failed optimistic write.

- [ ] Invoking an optimistic mutation updates subscribed query signals immediately before the REST mutation response returns.
- [ ] When the REST mutation succeeds, subsequent tag invalidation reconciles the cache cleanly with authoritative server data.
- [ ] When the REST mutation fails with no overlapping events, the cache rolls back cleanly to the pre-mutation state and surfaces the mutation error.
- [ ] When an in-flight refetch or SSE invalidation arrives while an optimistic mutation is pending and the mutation subsequently fails, the cache settles on the latest authoritative server truth — never retaining optimistic data and never reverting to stale pre-SSE data.
- [ ] The structured timeline records optimistic apply, concurrent refetch/SSE arrival, rollback and final cache reconciliation in order.
