# 01 — Workspace with a building library

**Epic:** 2
**Status:** done
**Label:** ready-for-agent
**Blocked by:** None — can start immediately
**Integration:** deferred to #7
**Builds:** Structure: two Angular CLI projects created with the CLI's generators and default settings, the `ng-gyro` library with `testing` as a secondary entry point. Contract: `ng-gyro` and `ng-gyro/testing` each expose one placeholder export; `ng-gyro` peers only on `@angular/core` and `@angular/common`, no `rxjs`; the `build` and `test` root scripts. Dependencies: Angular CLI 22 defaults (Vitest 5 + jsdom, Prettier, TypeScript 6).

**Demoable outcome:** From a fresh `pnpm install`, `build` produces the `ng-gyro` package with both entry points, and `test` runs one passing Vitest unit test per placeholder export.

- [x] A fresh install with pnpm succeeds on Node 24, with the pnpm version pinned by `packageManager`.
- [x] The workspace is an Angular CLI 22 multi-project workspace, zoneless, with the CLI's default tools and settings.
- [x] `build` produces a publishable `ng-gyro` package that exposes `ng-gyro` and `ng-gyro/testing`.
- [x] The built package declares only `@angular/core` and `@angular/common` as peer dependencies and does not depend on `rxjs`.
- [x] No transport entry point exists.
- [x] `test` runs Vitest on Node with jsdom, and one test per entry point imports its placeholder export and passes.

## Proof

_Built on:_ e15530bcdbbfb23e8aedca77bc629282f9b4ae8e

- Fresh pnpm install on Node 24, pnpm pinned — diff: `package.json:12`, `"packageManager": "pnpm@11.22.0"`; `pnpm install --frozen-lockfile` from an empty `node_modules` succeeded on Node v24.19.0 · not driven: no app in this Task
- Angular CLI 22 multi-project workspace, zoneless, CLI defaults — diff: `angular.json:7`, `newProjectRoot: "projects"` with the `ng-gyro` library on `@angular/build:library` and `@angular/build:unit-test`; no `zone.js` in `package.json`; Prettier, TypeScript ~6.0.2 and Vitest 5 as generated · not driven: no app in this Task
- `build` produces a publishable package exposing `ng-gyro` and `ng-gyro/testing` — diff: `projects/ng-gyro/package.json:9`, `exports` maps `.` and `./testing`; `pnpm build` writes `dist/ng-gyro/package.json` exporting both, backed by `fesm2022/ng-gyro.mjs` and `fesm2022/ng-gyro-testing.mjs` · not driven: no app in this Task
- Only `@angular/core` and `@angular/common` as peers, no `rxjs` — diff: `projects/ng-gyro/package.json:4`, the only peers; the built `dist/ng-gyro/package.json` has those two peers and no `dependencies` · not driven: no app in this Task
- No transport entry point — diff: `projects/ng-gyro/package.json:9`, `exports` holds only `.` and `./testing` · not driven: no app in this Task
- `test` runs Vitest on Node with jsdom, one passing test per entry point — test: `projects/ng-gyro/src/public-api.spec.ts` › `ng-gyro entry point > exposes its placeholder export`, passing; test: `projects/ng-gyro/testing/src/public-api.spec.ts` › `ng-gyro/testing entry point > exposes its placeholder export`, passing
