# 08 — Verify the leaf at the seam

**Epic:** 7
**Status:** todo
**Label:** ready-for-agent
**Blocked by:** #1, #2, #3, #4, #5, #6, #7
**Integration:** this Task
**Builds:** Seam 1 (the public APIs of `ng-gyro` and `ng-gyro/testing`, in Vitest) and Seam 2 (Playwright against the demo), as the Testing Decisions describe them, and the final `ng-gyro` size limit (every User Story at the seam, and 61)

**Demoable outcome:** The Spec's 61 User Stories hold end to end at both seams, with every workspace gate green.

- [ ] Vitest specs at the public APIs prove the types, loading, refreshing, failures, races, updates, `keepPreviousData` and testing harness cases the Testing Decisions list, with exact timing and without reaching into the engine.
- [ ] Playwright proves that scrolling loads more until the end, a failed page keeps the list and Retry loads it, a table page keeps its rows while the next one loads, and an edit, a delete and a WebSocket push reach both new pages.
- [ ] The `ng-gyro` size limit sits just above the measured size, and no higher than 6.25 kB.
- [ ] `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm size` and `pnpm e2e` all pass.
