# 05 — Verify the leaf at the seam

**Epic:** 4
**Status:** done
**Label:** ready-for-agent
**Blocked by:** #1, #2, #3, #4
**Integration:** this Task
**Builds:** Seam 1 (`ng-gyro/testing` public API in Vitest, including `expectTypeOf`, `pnpm build`, and `pnpm size`) and Seam 2 (demo Vitest specs and unchanged MSW / Playwright suites)

**Demoable outcome:** The entire `gyro.4` Spec holds end to end across both seams — every User Story, type inference guarantee, bundle size budget, and demo test passes with zero regressions.

- [x] Every User Story in the `gyro.4` Spec is verified end to end through the public `ng-gyro` and `ng-gyro/testing` APIs in Vitest (including declarative stubs, imperative pending/flush/error/verify, overlapping out-of-order calls and Trailing Refetch races, abort observation on `reset()`, mutation-driven tag Invalidation, Standard Schema bypass in the harness vs. enforcement in `testDefinition`, `expectTypeOf` type inference checks, and demo dogfooding specs), and `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm size`, and `pnpm e2e` all pass.

## Proof

_Built on:_ f3242c71a201ab26ca765702bd673a1a2d1c7471

- Every User Story (1–23) verified end to end across Seam 1 and Seam 2 — test: `projects/ng-gyro/testing/src/public-api.spec.ts` › `ng-gyro/testing seam integration` (6 seam integration tests), `projects/ng-gyro/testing/src/lib/testing-controller.spec.ts`, `projects/ng-gyro/testing/src/lib/test-definition.spec.ts`, `projects/demo/src/app/tasks/tasks.api.spec.ts`, `projects/demo/src/app/tasks/task-list/task-list.spec.ts`, `projects/demo/src/app/tasks/task-detail/task-detail.spec.ts`, `projects/demo/src/app/app.spec.ts`, and `e2e/tasks.spec.ts`, passing (`pnpm lint`, `pnpm typecheck`, `pnpm test` 188+28, `pnpm build`, `pnpm size` 3.16 kB / 4 kB & 2.84 kB / 10 kB, `pnpm e2e` 5/5)
