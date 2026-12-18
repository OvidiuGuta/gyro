# 07 — Verify the leaf at the seam

**Epic:** 2
**Status:** done
**Label:** ready-for-agent
**Blocked by:** #1, #2, #3, #4, #5, #6
**Integration:** this Task
**Builds:** Testing Decisions seam: the six root check commands, run from a clean install locally and by GitHub Actions on a real PR, with the Playwright and Vitest proof tests inside them.

**Demoable outcome:** The workspace Spec holds end to end: all six commands pass from a clean clone, CI passes on a real PR, and a deliberately failing change turns that PR red.

- [x] The Spec's user stories hold at the seam: from a clean clone and install, `lint`, `typecheck`, `test`, `build`, `e2e` and `size` all pass locally, and all six pass in GitHub Actions on a real PR; a deliberately failing change pushed to that PR turns its checks red, and reverting it turns them green.

## Proof

_Built on:_ 3392902bebdb7e8314bf2458b6830e710943064d

- The Spec's user stories hold at the seam — test: `projects/ng-gyro/test-setup.spec.ts` › `library test setup > serves GET /api/tasks from @gyro/mocks` and `› fails a request no handler matches`, passing; test: `e2e/tasks.spec.ts` › `the demo lists the tasks GET /api/tasks serves through its MSW worker`, passing · app:
  - a fresh clone of `3392902` with `pnpm install --frozen-lockfile` on Node 24 / pnpm 11.22.0, then `CI=true pnpm lint | typecheck | test | build | e2e | size`, all six exit 0 (size 193 B and 207 B)
  - all six green in GitHub Actions on PR #2 at `5f22403` (run 50329365892)
  - `bf1f37d` made `@gyro/mocks` serve one task fewer, and run 50330339230 went red on `test` and `e2e` (`toHaveText`, "locator resolved to 2 elements"), while `lint`, `typecheck`, `build` and `size` stayed green
  - the revert `9b6a039` brought all six back to green (run 50330821429)
  - every user story in the Spec maps to a command, test or file with no gaps; stories 14 (no mocks in the built package) and 24 (push to `main`) have no test that reaches them: 14 holds by `projects/ng-gyro/tsconfig.lib.json` and a clean `dist/` search, and 24 by `.github/workflows/ci.yml:9`
