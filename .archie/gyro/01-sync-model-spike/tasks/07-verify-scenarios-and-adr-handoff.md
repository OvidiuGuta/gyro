# 07 — Verify all 8 scenarios at the seam and prepare the ADR and glossary handoff

**Epic:** 1
**Status:** todo
**Label:** ready-for-agent
**Blocked by:** #1, #2, #3, #4, #5, #6
**Integration:** this Task
**Builds:** The public spike client + real MSW `http`/`sse`/`ws` Vitest Browser Mode (Chromium) integration seam; deterministic scripted runs for all 8 scenarios with timeline output; the written sync-model verdict, Architecture Decision Record and project glossary handoff to `main` while preserving the runnable prototype on `proto/sync-model-spike`.

**Demoable outcome:** All 8 deterministic scenarios run end to end against the public spike client and real MSW handlers in Vitest Browser Mode, emitting readable timelines and a written sync-model verdict, with the confirmed or amended sync model prepared as an Architecture Decision Record and glossary update for `main` while the throwaway spike remains preserved on `proto/sync-model-spike`.

- [ ] All 4 baseline scenarios (shared cache + dedup, mutation invalidating list/detail/count, polling with unsubscribe cleanup, SSE invalidation + WebSocket direct cache write) pass deterministically at the public spike client + MSW Browser Mode seam.
- [ ] All 4 stress scenarios (filtered over-invalidation, 10-event SSE burst coalescing, optimistic rollback vs overlapping refetch/SSE race, 3-page paginated invalidation) execute at the same seam and assert against the upfront failure criteria, printing readable event-to-fetch timelines.
- [ ] A concise written verdict summarizes what held, what failed or showed friction (both runtime mechanics and authoring ergonomics) and any structural amendments required for tag invalidation.
- [ ] The confirmed or amended sync model is drafted as an Architecture Decision Record and settled domain terminology is drafted for the project glossary ready to land on `main`, while all throwaway spike code stays isolated on branch `proto/sync-model-spike` so workspace setup starts from a clean `main`.
