# 09 — Verify the leaf at the seam

**Epic:** 3.1
**Status:** done
**Label:** ready-for-agent
**Blocked by:** #1, #2, #3, #4, #5, #6, #7, #8
**Integration:** this Task
**Builds:** Testing Decisions: Seam 1, the public API in Vitest (TestBed host component, `injectQuery` on `defineQuery` / `defineTag` definitions, against `@gyro/mocks` through `msw/node`, with `expectTypeOf` for inference); Seam 2, Playwright on the demo (list → task → back).

**Demoable outcome:** The Spec's user stories hold at both seams against the finished leaf.

- [x] Every user story in the Spec is proven at the public API in Vitest or in Playwright on the demo, and the gaps found along the way are fixed or reported.

## Proof

_Built on:_ 769f824

- Every user story in the Spec is proven at the public API in Vitest or in Playwright on the demo, and the gaps found along the way are fixed or reported — test: seam 1 `projects/ng-gyro/src/public-api.spec.ts` (definitions as an app writes them, against `@gyro/mocks` through `msw/node`): `shares one entry and one request between components reading the same data, and a remount fetches nothing`, `follows its args from SKIP to task to task`, `shows a failing request as the error, sends it once, and sends it again on the next subscribe`; seam 2 `e2e/tasks.spec.ts` › `moving from the list to a task and back reuses the cache, requesting each once` and `the demo is styled by Tailwind, on a dark background`, all passing. The other stories map to the unit tests named in #1–#8's proofs.

Bugs fixed here, each pinned by a regression test in `projects/ng-gyro/src/lib/inject-query.spec.ts` › `idle entries`:
- `provideGyro({ maxIdleEntries: undefined })` erased the default and evicted every idle entry › `keeps the default bound when maxIdleEntries is given as undefined`.
- A ref could subscribe to an entry evicted between its lookup and its subscription, splitting its args across two entries › `never leaves a ref on an entry evicted before it subscribed, so its args keep one shared entry`.

No test reaches:
- Story 24 (a failed refetch keeps the last good `data` beside `error`): nothing refetches a successful entry until 3.2 adds invalidation.

Gap, reported, then dropped from the Spec by the user (moved to Out of Scope):
- Story 7, "unused definitions tree-shake away": an unused `defineQuery` or `defineTag` export stays in the demo's production `main.js`, even with `/* @__NO_SIDE_EFFECTS__ */` on both. No Task targeted it.
