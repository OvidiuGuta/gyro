# Spec: Workspace

**Epic:** 2

## Problem Statement

The repository holds only plans, an ADR and a verdict; the spike's code lives on `proto/sync-model-spike` and was deliberately kept off `main`. Every Epic from `03-core-engine` onward needs somewhere to build `ng-gyro`, a fake backend to run against, fast tests, a real browser to prove realtime behaviour, and CI that refuses a broken PR. Wiring all of that inside the first engine Epic would mix toolchain problems with engine problems, and each later Epic would pay for whatever was left half-wired.

## Solution

An Angular CLI + pnpm workspace on Angular 22+, zoneless, using the CLI's default tools and settings, holding three things: the `ng-gyro` library with its `ng-gyro` and empty `ng-gyro/testing` entry points, a demo app that is both the dev playground and the only Playwright target, and one private set of MSW handlers on the spike's task domain shared by the demo dev server, Vitest and Playwright. Each piece is proven by one trivial check: a placeholder export from each entry point, one Vitest unit test running on Node with jsdom, the demo app showing data fetched from a single MSW endpoint, and one Playwright test asserting it in Chromium. GitHub Actions gates every PR on lint, typecheck, unit tests, library build, e2e and a loose bundle-size budget. No engine code lands here.

## User Stories

1. As a library author, I want an Angular CLI multi-project workspace managed by pnpm, so that the library and the demo app build, serve and test from one install with the CLI's own commands.
2. As a library author, I want the workspace on Angular 22+ and zoneless from the first commit, so that nothing in Gyro is ever written against zone.js change detection.
3. As a library author, I want the workspace to follow Angular CLI default tools and settings, so that the setup stays conventional and `/archie-setup` can layer project rules on top later.
4. As a library author, I want an `ng-gyro` library project that builds into a publishable Angular package, so that every later Epic adds code to a package that already builds.
5. As a library author, I want the primary `ng-gyro` entry point to expose a placeholder export, so that the build and an import from the demo app prove the entry point resolves.
6. As a library author, I want an empty `ng-gyro/testing` secondary entry point with a placeholder export, so that secondary entry point wiring is proven once before `04-testing-kit` fills it.
7. As a library author, I want transport entry points left out of the skeleton, so that the Epic that decides a transport also decides whether it gets its own entry point.
8. As a library author, I want library unit tests to run in Vitest on Node with jsdom through the CLI's test command, so that the test loop stays fast as the engine grows.
9. As a library author, I want one trivial unit test against the placeholder export, so that the unit test runner is proven green locally and in CI.
10. As a library author, I want a demo app in the workspace that imports `ng-gyro` from the library project, so that library changes show up in a running app without publishing.
11. As a library author, I want the demo app to be the dev playground each feature Epic adds a screen to, so that every feature has somewhere to be seen working.
12. As a library author, I want one private, workspace-only set of MSW handlers on the spike's task domain, so that the demo, unit tests and e2e tests all run against the same fake API.
13. As a library author, I want the shared MSW handlers to start with a single task endpoint serving a hardcoded list, so that the wiring is proven without building the domain ahead of the Epics that need it.
14. As a library author, I want the shared MSW handlers never to be part of the published package, so that consumers do not ship Gyro's fake API.
15. As a library author, I want the demo dev server to run on the shared MSW handlers in the browser, so that I can develop against the task domain with no backend running.
16. As a library author, I want the demo app to show data fetched from the single MSW endpoint, so that MSW in the dev server is proven by something visible.
17. As a library author, I want Vitest to be able to use the shared MSW handlers, so that later Epics can write unit and integration tests against the same domain the demo uses.
18. As a library author, I want Playwright e2e tests that drive only the demo app in Chromium on the shared MSW handlers, so that real browser `fetch`, `EventSource` and `WebSocket` are covered where Node tests cannot reach.
19. As a library author, I want one trivial Playwright test asserting the demo shows the MSW-served data, so that the e2e runner and MSW in the browser are proven green together.
20. As a library author, I want lint run through the CLI's lint command with its default rules, so that CI has a lint gate before any project rules exist.
21. As a library author, I want a typecheck across the library, the demo app and the tests, so that a type error anywhere fails CI even where no test runs.
22. As a library author, I want a bundle-size check on the built library with a loose starting budget, so that every Epic from `03` to `07` sees what it adds, and the budget can be tightened after `03`.
23. As a library author, I want a GitHub Actions workflow that runs lint, typecheck, unit tests, library build, e2e and the size check on every PR, so that a red check is visible on every PR before it merges (branch protection is left off for now).
24. As a library author, I want the same checks to run on `main` after merge, so that `main` is always known green.
25. As a library author, I want each check runnable locally with one command, so that a CI failure can be reproduced without reading the workflow.

## Implementation Decisions

- **Data:** Nothing persists. The one MSW endpoint serves a short hardcoded `Task[]` on the spike's model `{ id, title, status: 'open' | 'done', updatedAt, version }`. `03` replaces it with a real in-memory store and the rest of the task endpoints.
- **Contract:**
  - `ng-gyro` and `ng-gyro/testing` each expose one placeholder export, imported by the demo and by one unit test.
  - `ng-gyro` declares only `@angular/core` and `@angular/common` as peer dependencies. No `rxjs`.
  - The shared MSW handlers are imported as `@gyro/mocks`: the handler list plus the `Task` type. The only handler is `GET /api/tasks` → `Task[]`.
  - The demo's root page lists the tasks it fetched, so a person and a Playwright test can both see that MSW answered.
  - The workspace's check surface is six root scripts: `lint`, `typecheck`, `test`, `build`, `e2e` and `size`. Each one runs the same way locally and in CI.
- **Structure:**
  - Two Angular CLI projects, created with the CLI's generators and default settings: the `ng-gyro` library, with `testing` as a secondary entry point, and the `demo` application.
  - `@gyro/mocks` is plain TypeScript reached through a tsconfig path alias. It has no build target and is never imported by the library's source.
  - The demo always starts the MSW browser worker before bootstrapping, with no environment switch, and serves the worker script as a static asset.
  - The library's test target loads a setup file that runs `msw/node`'s `setupServer` with `@gyro/mocks`, resets handlers after each test, and fails on unhandled requests.
  - `ng lint` uses angular-eslint's defaults.
  - `ng e2e` runs Playwright against the demo dev server.
  - `typecheck` covers library, demo and spec sources.
  - One GitHub Actions workflow runs all six checks on every PR and on pushes to `main`, on the Node 24 LTS line with pnpm as pinned by `packageManager`.
- **Dependencies:** Angular CLI 22 defaults (Vitest 5 + jsdom, Prettier, TypeScript 6), plus:
  - `msw` 3
  - `angular-eslint`, via `ng lint`'s own prompt
  - `playwright-ng-schematics` and `@playwright/test`, via `ng add playwright-ng-schematics`
  - `size-limit` with `@size-limit/preset-small-lib`

  `size-limit` measures each entry point after tree-shaking with Angular external, starting at 10 kB gzipped per entry point. Recorded in ADR-0002.

## Testing Decisions

- **Seam:** the six root check commands, run from a clean install locally and by GitHub Actions on a real PR.
  - Inside them, two proof tests carry the integration behaviour:
    - A Playwright test asserts that the demo, importing `ng-gyro`, lists the tasks served by `GET /api/tasks` through the in-app MSW worker.
    - A Vitest test asserts that a `fetch` to `GET /api/tasks` is intercepted by `msw/node` under jsdom.
  - One trivial unit test per entry point covers the placeholder exports.
  - The closing Task proves the gate blocks merges: it pushes one deliberately failing change on a PR, confirms the PR goes red, then reverts it.
- **Prior art:** none on `main`. The spike's scenario suite on `proto/sync-model-spike` is prior art only for driving MSW from tests. Its Browser Mode setup is deliberately not followed (ADR-0002).

## Out of Scope

- Any engine code: definitions, the REST adapter, the cache, `injectQuery` / `injectMutation` / `injectAction` (`03-core-engine`).
- The contents of `ng-gyro/testing`, and whether consumers get MSW handler factories (`04-testing-kit`).
- Transport entry points and SSE / WS mocking strategy in Node tests (`05-update-strategies` decides between an `EventSource` polyfill and reading SSE over `fetch` streams).
- Growing the task domain beyond one endpoint; each feature Epic adds what it needs.
- Publishing, versioning, the packed-tarball smoke test, docs and hosting the demo app (`08-release`).
- Project-specific lint, format and TypeScript rules beyond Angular CLI defaults (`/archie-setup`).
- Tightening the bundle-size budget to a real target (after `03`).
- Reusing spike code; the workspace starts clean, per ADR-0001.
- Nx, rxjs in Gyro's code, a real test server, and GraphQL / tRPC tooling.

## Further Notes

- Inherited from the root Epic: Angular CLI multi-project workspace with pnpm and no Nx, Angular 22+ zoneless, signals only, no rxjs in Gyro's code, one npm package `ng-gyro` with secondary entry points, MSW as the only fake backend.
- Choosing Node with jsdom for unit tests trades real browser APIs for speed. MSW's `sse()` refuses to start without a global `EventSource`, so Playwright on the demo app is the only place real browser transports are exercised (see `.archie/research/mock-backend-for-integration-tests.md`).
- Unverified in the research and worth checking in design: whether `msw/vite` plugs into the Angular CLI dev server, and whether streamed SSE survives `@msw/playwright`'s `page.route()`, which bears on serving MSW to Playwright through the in-app worker instead.
- The spike's toolchain on `proto/sync-model-spike` (MSW 3, Vitest, Playwright) is prior art for versions, not code to copy.
