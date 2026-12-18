# 07 — Verify all 8 scenarios at the seam and prepare the ADR and glossary handoff

**Epic:** 1
**Status:** done
**Label:** ready-for-agent
**Blocked by:** #1, #2, #3, #4, #5, #6
**Integration:** this Task
**Builds:** The public spike client + real MSW `http`/`sse`/`ws` Vitest Browser Mode (Chromium) integration seam; deterministic scripted runs for all 8 scenarios with timeline output; the written sync-model verdict, Architecture Decision Record and project glossary handoff to `main` while preserving the runnable prototype on `proto/sync-model-spike`.

**Demoable outcome:** All 8 deterministic scenarios run end to end against the public spike client and real MSW handlers in Vitest Browser Mode, emitting readable timelines and a written sync-model verdict, with the confirmed or amended sync model prepared as an Architecture Decision Record and glossary update for `main` while the throwaway spike remains preserved on `proto/sync-model-spike`.

- [x] All 4 baseline scenarios (shared cache + dedup, mutation invalidating list/detail/count, polling with unsubscribe cleanup, SSE invalidation + WebSocket direct cache write) pass deterministically at the public spike client + MSW Browser Mode seam.
- [x] All 4 stress scenarios (filtered over-invalidation, 10-event SSE burst coalescing, optimistic rollback vs overlapping refetch/SSE race, 3-page paginated invalidation) execute at the same seam and assert against the upfront failure criteria, printing readable event-to-fetch timelines.
- [x] A concise written verdict summarizes what held, what failed or showed friction (both runtime mechanics and authoring ergonomics) and any structural amendments required for tag invalidation.
- [x] The confirmed or amended sync model is drafted as an Architecture Decision Record and settled domain terminology is drafted for the project glossary ready to land on `main`, while all throwaway spike code stays isolated on branch `proto/sync-model-spike` so workspace setup starts from a clean `main`.

## Proof

_Built on:_ 0dc65474731f771cfefaacea2209795e11aae3fd

- All 4 baseline scenarios pass deterministically at the public spike client + MSW Browser Mode seam — test: `src/scenarios/sync-model-scenarios.spec.ts` › `Baseline 1: deduplicates concurrent subscribers and shares reactive cache updates cleanly`, `Baseline 2: mutating and creating tasks invalidates detail, relevant lists, and summary in one flow`, `Baseline 3: polling refreshes via the invalidation primitive, coalesces with in-flight fetches, and stops on unsubscribe`, `Baseline 4: SSE invalidation triggers targeted refetches while WebSocket pushes update cache with zero REST refetch`, passing (52/52 total tests in Chromium)
- All 4 stress scenarios execute at the same seam and assert against the upfront failure criteria, printing readable event-to-fetch timelines — test: `src/scenarios/sync-model-scenarios.spec.ts` › `Stress 1: measures coarse over-invalidation vs fine-grained filtered tags (0 refetches on status=done)`, `Stress 2: coalesces a 10-event SSE burst within 50ms into <=1 idle refetch and <=1 trailing refetch when in flight`, `Stress 3: failed optimistic mutation overlapping refetch or SSE settles on latest server truth with 0 leakage`, `Stress 4: keeps 3 loaded pages consistent on delete/edit/insert with 0 duplicates, 0 dropped items, and 0 unsubscribed-page refetches`, passing
- A concise written verdict summarizes what held, what failed or showed friction and any structural amendments required — diff: `docs/sync-model-verdict.md:1-44`, tables all 8 observed results, documents runtime and ergonomic friction, and specifies 4 structural amendments · not driven (prose artifact for author review)
- Confirmed/amended sync model drafted as an ADR and settled domain terminology drafted for the project glossary ready to land on `main` while spike code stays isolated on `proto/sync-model-spike` — diff: `docs/adr/0001-tag-invalidation-sync-model.md:1-64` and `CONTEXT.md:1-31` · not driven (post-sign-off git handoff to `main`)
