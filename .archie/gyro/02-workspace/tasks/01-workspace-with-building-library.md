# 01 — Workspace with a building library

**Epic:** 2
**Status:** todo
**Label:** ready-for-agent
**Blocked by:** None — can start immediately
**Integration:** deferred to #7
**Builds:** Structure: two Angular CLI projects created with the CLI's generators and default settings, the `ng-gyro` library with `testing` as a secondary entry point. Contract: `ng-gyro` and `ng-gyro/testing` each expose one placeholder export; `ng-gyro` peers only on `@angular/core` and `@angular/common`, no `rxjs`; the `build` and `test` root scripts. Dependencies: Angular CLI 22 defaults (Vitest 5 + jsdom, Prettier, TypeScript 6).

**Demoable outcome:** From a fresh `pnpm install`, `build` produces the `ng-gyro` package with both entry points, and `test` runs one passing Vitest unit test per placeholder export.

- [ ] A fresh install with pnpm succeeds on Node 24, with the pnpm version pinned by `packageManager`.
- [ ] The workspace is an Angular CLI 22 multi-project workspace, zoneless, with the CLI's default tools and settings.
- [ ] `build` produces a publishable `ng-gyro` package that exposes `ng-gyro` and `ng-gyro/testing`.
- [ ] The built package declares only `@angular/core` and `@angular/common` as peer dependencies and does not depend on `rxjs`.
- [ ] No transport entry point exists.
- [ ] `test` runs Vitest on Node with jsdom, and one test per entry point imports its placeholder export and passes.
