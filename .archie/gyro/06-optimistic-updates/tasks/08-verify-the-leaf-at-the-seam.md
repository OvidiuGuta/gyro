# 08 — Verify the leaf at the seam

**Epic:** 6
**Status:** done
**Label:** ready-for-agent
**Blocked by:** #1, #2, #3, #4, #5, #6, #7
**Integration:** this Task
**Builds:** Seam 1 (the public APIs of `ng-gyro` and `ng-gyro/testing`, in Vitest) and Seam 2 (Playwright against the demo), as the Testing Decisions describe them (User Stories 41, 42 and every other story at the seam)

**Demoable outcome:** The Spec's 46 User Stories hold end to end at both seams, with every workspace gate green.

- [x] Vitest specs at the public APIs prove the types, targeting, joins, mutations, races, `getQueryData` and testing harness cases the Testing Decisions list, with exact timing and without reaching into the engine.
- [x] Playwright proves instant edit, create and delete with slow saves on, a task moving between filters, rollback with the error message after a failed save, and a WebSocket push reaching the detail page and every filtered list with zero extra GETs.
- [x] `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm size` (`ng-gyro` within 5.5 kB, `ng-gyro/testing` within 10 kB) and `pnpm e2e` all pass.

## Proof

_Built on:_ b2853532ea765c9bf36ffadae438bc685fa3781d

- Vitest specs at the public APIs prove the types, targeting, joins, mutations, races, `getQueryData` and harness cases — test: `projects/ng-gyro/src/public-api.spec.ts` › `Cache Updates and optimistic mutations at the public API` (9 tests, 12 cases, every fetch settled by hand); `projects/ng-gyro/testing/src/public-api.spec.ts` › `optimistic mutations with provideGyroTesting and GyroTestingController > shows a mutation's optimistic data while its call is pending, then flushed or failed with its refetch`, passing
- Playwright proves instant edit, create and delete, a move between filters, rollback with its message, and a push reaching the detail and every filtered list with zero extra GETs — test: `e2e/optimistic.spec.ts` (5 tests, slow saves on, each asserting that no save was answered yet); `e2e/realtime.spec.ts` › `WebSocket push updates header counts, detail, and every filtered list with zero extra GET requests`, passing, and 90 of 90 with `--repeat-each=10`
- Every gate passes — gates: build, lint, typecheck; test 407 library and 120 demo; size `ng-gyro` 5.49 of 5.5 kB, `ng-gyro/testing` 5.26 of 10 kB; e2e 14 of 14

One bug found and fixed here: `update` rejected `{ ...task, status: 'done' }` without a cast, as TypeScript widened the literal (`projects/ng-gyro/src/lib/gyro-cache.ts:19`), covered by `projects/ng-gyro/src/lib/inject-gyro.spec.ts` › `accepts a literal set on a union field with no cast, by query and by Typed Tag, and rejects one outside it`.
