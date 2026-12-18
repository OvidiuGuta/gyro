# 05 — Lint, typecheck and size checks

**Epic:** 2
**Status:** todo
**Label:** ready-for-agent
**Blocked by:** #3
**Integration:** deferred to #7
**Builds:** Structure: `ng lint` uses angular-eslint's defaults; `typecheck` covers library, demo and spec sources. Contract: the `lint`, `typecheck` and `size` root scripts. Dependencies: `angular-eslint` via `ng lint`'s own prompt; `size-limit` with `@size-limit/preset-small-lib`, measuring each entry point after tree-shaking with Angular external, at 10 kB gzipped per entry point.

**Demoable outcome:** `lint`, `typecheck` and `size` each pass on the workspace, and each fails on a planted violation.

- [ ] `lint` runs angular-eslint's default rules across the library, the demo and `@gyro/mocks`, and passes.
- [ ] A planted lint error makes `lint` fail.
- [ ] `typecheck` covers library, demo, `@gyro/mocks` and spec sources, and passes.
- [ ] A planted type error in a spec file makes `typecheck` fail.
- [ ] `size` reports a gzipped size for `ng-gyro` and for `ng-gyro/testing` from the built package, each with Angular external, and passes under 10 kB.
- [ ] Lowering the limit below the current size makes `size` fail.
