# 06 — Verify the leaf at the seam

**Epic:** 3.2
**Status:** done
**Label:** ready-for-agent
**Blocked by:** #1, #2, #3, #4, #5
**Integration:** this Task
**Builds:** Seam 1 (public API in Vitest against `@gyro/mocks` via `msw/node` and controlled handlers, with `expectTypeOf` inference checks) and Seam 2 (Playwright e2e on the demo).

**Demoable outcome:** Every story in Epic `3.2`'s Spec is proven end to end at both seams, with lint, typecheck, unit/integration tests, Playwright e2e, build and size-limit all passing.

- [x] Every story in Epic `3.2`'s Spec holds end to end across the Vitest public API seam (including `expectTypeOf` inference checks, overlapping calls, Trailing Refetch races, component destroy mid-flight, `reset()` abort and suppression, per-injector isolation and SSR safety) and Playwright e2e on the demo (live header + detail + list refresh on task edit and manual `ref.invalidate()`), with `QueryEngine` never tested directly and the core entry point inside its size budget.

## Proof

_Built on:_ b2418643fd60737e1c60bd3ad685f8434c152520

- Every story in Epic `3.2`'s Spec holds end to end across the Vitest public API seam and Playwright e2e on the demo, with `QueryEngine` never tested directly and the core entry point inside its size budget — test:
  - Seam 1 (`projects/ng-gyro/src/public-api.spec.ts`): `mutations, actions, invalidation and reset at the public API, against the mock backend > patches a task through MSW, refreshes subscribed queries live, and marks unsubscribed entries stale until remount`, `never invalidates tags when a mutation fails against MSW`, `runs a one-off action against MSW with schema validation without touching cached queries`, `supports imperative ref.invalidate(), gyro.invalidate(), and gyro.reset() recovery against MSW`; plus `inject-mutation.spec.ts` (22 tests), `inject-action.spec.ts` (17 tests), `inject-gyro.spec.ts` (17 tests), `inject-query.spec.ts` (47 tests), and `projects/demo/src/app/**.spec.ts` (23 tests), all passing
  - Seam 2 (`e2e/tasks.spec.ts`): `editing a task updates the persistent header and detail view live, and shows the updated task on the list`, `clicking Refresh on a task detail page triggers a fresh GET via ref.invalidate()`, all 5/5 Playwright tests passing
  - Core bundle: `ng-gyro` 2.84 kB / 10 kB limit (`pnpm size` passing)
