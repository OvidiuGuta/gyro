# 08 — Verify the leaf at the seam

**Epic:** 7
**Status:** done
**Label:** ready-for-agent
**Blocked by:** #1, #2, #3, #4, #5, #6, #7
**Integration:** this Task
**Builds:** Seam 1 (the public APIs of `ng-gyro` and `ng-gyro/testing`, in Vitest) and Seam 2 (Playwright against the demo), as the Testing Decisions describe them, and the final `ng-gyro` size limit (every User Story at the seam, and 61)

**Demoable outcome:** The Spec's 61 User Stories hold end to end at both seams, with every workspace gate green.

- [x] Vitest specs at the public APIs prove the types, loading, refreshing, failures, races, updates, `keepPreviousData` and testing harness cases the Testing Decisions list, with exact timing and without reaching into the engine.
- [x] Playwright proves that scrolling loads more until the end, a failed page keeps the list and Retry loads it, a table page keeps its rows while the next one loads, and an edit, a delete and a WebSocket push reach both new pages.
- [x] The `ng-gyro` size limit sits just above the measured size, and no higher than 6.25 kB.
- [x] `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm size` and `pnpm e2e` all pass.

## Proof

_Built on:_ 8b3e3385e997e46bfc91d60a770294792ec1eed3

- Vitest at the public APIs proves the types, loading, refreshing, failures, races, updates, `keepPreviousData` and testing harness cases — test: `projects/ng-gyro/src/lib/inject-paginated-query.spec.ts`, `projects/ng-gyro/src/lib/paginated-query.spec.ts`, `projects/ng-gyro/src/lib/keep-previous-data.spec.ts`, `projects/ng-gyro/testing/src/lib/testing-controller.spec.ts` and `projects/ng-gyro/testing/src/lib/test-definition.spec.ts`, all through the public functions; the cases no single Task owned are under `injectPaginatedQuery moving between lists` and `starts no refresh in a hidden tab, not even after a next page, and refreshes every page once visible again`, passing
- Playwright proves scrolling to the end, a failed page with Retry, a table page keeping its rows, and an edit, a delete and a WebSocket push reaching both pages — test: `e2e/pagination.spec.ts` › `scrolling the feed loads 20 more tasks at a time in place, until all are shown`, `a failed page keeps the feed, and scrolling asks for nothing until Retry loads it`, `a table page keeps its rows, dimmed, until the next page has loaded`, `an edit reaches the feed and the table before the server answers`, `a delete reaches the feed and the table before the server answers`, `a WebSocket push reaches the feed and the table with no request`, passing, and 48 of 48 when repeated 8 times
- The `ng-gyro` limit sits just above the measured size — diff: `.size-limit.json:8`, 6.23 kB for 6217 bytes · gate: `size-limit` passes
- Every gate passes — gate: one library build, then the commands behind each `pnpm` script: `ng lint`, `tsc -b --noEmit`, `ng test` (537 library and 187 demo tests), `size-limit` and Playwright (20 of 20)
