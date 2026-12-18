# 05 — Lint, typecheck and size checks

**Epic:** 2
**Status:** done
**Label:** ready-for-agent
**Blocked by:** #3
**Integration:** deferred to #7
**Builds:** Structure: `ng lint` uses angular-eslint's defaults; `typecheck` covers library, demo and spec sources. Contract: the `lint`, `typecheck` and `size` root scripts. Dependencies: `angular-eslint` via `ng lint`'s own prompt; `size-limit` with `@size-limit/preset-small-lib`, measuring each entry point after tree-shaking with Angular external, at 10 kB gzipped per entry point.

**Demoable outcome:** `lint`, `typecheck` and `size` each pass on the workspace, and each fails on a planted violation.

- [x] `lint` runs angular-eslint's default rules across the library, the demo and `@gyro/mocks`, and passes.
- [x] A planted lint error makes `lint` fail.
- [x] `typecheck` covers library, demo, `@gyro/mocks` and spec sources, and passes.
- [x] A planted type error in a spec file makes `typecheck` fail.
- [x] `size` reports a gzipped size for `ng-gyro` and for `ng-gyro/testing` from the built package, each with Angular external, and passes under 10 kB.
- [x] Lowering the limit below the current size makes `size` fail.

## Proof

_Built on:_ 3616678a80883484b0b230dfa2fe758c61785503

- `lint` runs angular-eslint's default rules across the library, the demo and `@gyro/mocks`, and passes — diff: `package.json:11` `ng lint`; the `ng-gyro` lint target at `angular.json:37` and the demo's at `angular.json:120`, whose patterns add `projects/mocks/**/*.ts` and `e2e/**/*.ts`; default angular-eslint configs in `eslint.config.js`; `pnpm lint` exit 0 · not driven: tooling, no app
- A planted lint error makes `lint` fail — diff: same targets; an `any` planted in `@gyro/mocks` made `pnpm lint` exit 1 on `@typescript-eslint/no-explicit-any`, reverted · not driven: tooling, no app
- `typecheck` covers library, demo, `@gyro/mocks` and spec sources, and passes — diff: `package.json:12` `pnpm build && tsc -b --noEmit` over the solution `tsconfig.json`, which references the library, library spec, demo app, demo spec and e2e configs; `@gyro/mocks` is compiled through their imports; exit 0 · not driven: tooling, no app
- A planted type error in a spec file makes `typecheck` fail — diff: same script; a TS2322 planted in `projects/ng-gyro/src/public-api.spec.ts` made `pnpm typecheck` exit 2, reverted · not driven: tooling, no app
- `size` reports a gzipped size for `ng-gyro` and `ng-gyro/testing` from the built package, Angular external, under 10 kB — diff: `package.json:13` and `.size-limit.json:2`, one entry per built `fesm2022` bundle, `ignore` on the two Angular peers, `gzip: true`; `pnpm size` reports 193 B and 207 B · not driven: tooling, no app
- Lowering the limit below the current size makes `size` fail — diff: `.size-limit.json:7`; at `100 B`, `pnpm size` exited 1 ("exceeded by 93 B"), restored to `10 kB` · not driven: tooling, no app
