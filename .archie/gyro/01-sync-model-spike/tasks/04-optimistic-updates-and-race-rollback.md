# 04 — Add optimistic updates with rollback under concurrent refetch and SSE races

**Epic:** 1
**Status:** done
**Label:** ready-for-agent
**Blocked by:** #3
**Integration:** deferred to #7
**Builds:** Optimistic update and rollback hooks on `defineMutation` and the spike client; cache concurrency/version guards preventing failed optimistic writes, overlapping in-flight refetches and incoming SSE invalidations from corrupting settled cache state.

**Demoable outcome:** A mutation applies an optimistic local update immediately, rolls back cleanly if the server rejects it, and settles on the latest authoritative server state even when an in-flight refetch or SSE invalidation overlaps the failed optimistic write.

- [x] Invoking an optimistic mutation updates subscribed query signals immediately before the REST mutation response returns.
- [x] When the REST mutation succeeds, subsequent tag invalidation reconciles the cache cleanly with authoritative server data.
- [x] When the REST mutation fails with no overlapping events, the cache rolls back cleanly to the pre-mutation state and surfaces the mutation error.
- [x] When an in-flight refetch or SSE invalidation arrives while an optimistic mutation is pending and the mutation subsequently fails, the cache settles on the latest authoritative server truth — never retaining optimistic data and never reverting to stale pre-SSE data.
- [x] The structured timeline records optimistic apply, concurrent refetch/SSE arrival, rollback and final cache reconciliation in order.

## Proof

_Built on:_ 0ecb0b6ee5d43365b50303fd349682897559293a

- Invoking an optimistic mutation updates subscribed query signals immediately before the REST mutation response returns — test: `src/engine/optimistic.spec.ts` › `updates subscribed query signals immediately before the REST mutation response returns`, passing
- When the REST mutation succeeds, subsequent tag invalidation reconciles the cache cleanly with authoritative server data — test: `src/engine/optimistic.spec.ts` › `reconciles the cache cleanly with authoritative server data after a successful optimistic mutation`, passing
- When the REST mutation fails with no overlapping events, the cache rolls back cleanly to the pre-mutation state and surfaces the mutation error — test: `src/engine/optimistic.spec.ts` › `rolls back cleanly to pre-mutation state and surfaces the mutation error when the REST mutation fails with no overlapping events`, passing
- When an in-flight refetch or SSE invalidation arrives while an optimistic mutation is pending and the mutation subsequently fails, the cache settles on the latest authoritative server truth — test: `src/engine/optimistic.spec.ts` › `settles on latest authoritative server truth when an in-flight refetch completes during a pending optimistic mutation that later fails`, `settles on latest server truth when an SSE invalidation arrives during a pending optimistic mutation that fails (both before and after SSE refetch settles)`, and `preserves a second concurrent optimistic mutation when the first optimistic mutation fails and rolls back`, passing
- The structured timeline records optimistic apply, concurrent refetch/SSE arrival, rollback and final cache reconciliation in order — test: `src/engine/optimistic.spec.ts` › `settles on latest authoritative server truth when an in-flight refetch completes during a pending optimistic mutation that later fails` and `settles on latest server truth when an SSE invalidation arrives during a pending optimistic mutation that fails (both before and after SSE refetch settles)`, passing
