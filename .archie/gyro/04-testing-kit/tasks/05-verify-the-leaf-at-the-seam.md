# 05 — Verify the leaf at the seam

**Epic:** 4
**Status:** todo
**Label:** ready-for-agent
**Blocked by:** #1, #2, #3, #4
**Integration:** this Task
**Builds:** Seam 1 (`ng-gyro/testing` public API in Vitest, including `expectTypeOf`, `pnpm build`, and `pnpm size`) and Seam 2 (demo Vitest specs and unchanged MSW / Playwright suites)

**Demoable outcome:** The entire `gyro.4` Spec holds end to end across both seams — every User Story, type inference guarantee, bundle size budget, and demo test passes with zero regressions.

- [ ] Every User Story in the `gyro.4` Spec is verified end to end through the public `ng-gyro` and `ng-gyro/testing` APIs in Vitest (including declarative stubs, imperative pending/flush/error/verify, overlapping out-of-order calls and Trailing Refetch races, abort observation on `reset()`, mutation-driven tag Invalidation, Standard Schema bypass in the harness vs. enforcement in `testDefinition`, `expectTypeOf` type inference checks, and demo dogfooding specs), and `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm size`, and `pnpm e2e` all pass.
