# 08 — Verify the leaf at the seam

**Epic:** 6
**Status:** todo
**Label:** ready-for-agent
**Blocked by:** #1, #2, #3, #4, #5, #6, #7
**Integration:** this Task
**Builds:** Seam 1 (the public APIs of `ng-gyro` and `ng-gyro/testing`, in Vitest) and Seam 2 (Playwright against the demo), as the Testing Decisions describe them (User Stories 41, 42 and every other story at the seam)

**Demoable outcome:** The Spec's 46 User Stories hold end to end at both seams, with every workspace gate green.

- [ ] Vitest specs at the public APIs prove the types, targeting, joins, mutations, races, `getQueryData` and testing harness cases the Testing Decisions list, with exact timing and without reaching into the engine.
- [ ] Playwright proves instant edit, create and delete with slow saves on, a task moving between filters, rollback with the error message after a failed save, and a WebSocket push reaching the detail page and every filtered list with zero extra GETs.
- [ ] `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm size` (`ng-gyro` within 5.5 kB, `ng-gyro/testing` within 10 kB) and `pnpm e2e` all pass.
