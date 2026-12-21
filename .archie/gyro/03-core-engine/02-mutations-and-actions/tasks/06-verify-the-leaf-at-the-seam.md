# 06 — Verify the leaf at the seam

**Epic:** 3.2
**Status:** todo
**Label:** ready-for-agent
**Blocked by:** #1, #2, #3, #4, #5
**Integration:** this Task
**Builds:** Seam 1 (public API in Vitest against `@gyro/mocks` via `msw/node` and controlled handlers, with `expectTypeOf` inference checks) and Seam 2 (Playwright e2e on the demo).

**Demoable outcome:** Every story in Epic `3.2`'s Spec is proven end to end at both seams, with lint, typecheck, unit/integration tests, Playwright e2e, build and size-limit all passing.

- [ ] Every story in Epic `3.2`'s Spec holds end to end across the Vitest public API seam (including `expectTypeOf` inference checks, overlapping calls, Trailing Refetch races, component destroy mid-flight, `reset()` abort and suppression, per-injector isolation and SSR safety) and Playwright e2e on the demo (live header + detail + list refresh on task edit and manual `ref.invalidate()`), with `QueryEngine` never tested directly and the core entry point inside its size budget.
