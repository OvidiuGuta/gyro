# 04 — E2E on the demo

**Epic:** 2
**Status:** done
**Label:** ready-for-agent
**Blocked by:** #3
**Integration:** deferred to #7
**Builds:** Structure: `ng e2e` runs Playwright against the demo dev server. Contract: the `e2e` root script. Dependencies: `playwright-ng-schematics` and `@playwright/test`, via `ng add playwright-ng-schematics`.

**Demoable outcome:** `e2e` starts the demo, drives it in Chromium, and passes a test asserting the page lists the tasks served by the in-app MSW worker.

- [x] The demo has an `e2e` target added by `ng add playwright-ng-schematics`.
- [x] `e2e` starts the demo dev server itself and runs headless in Chromium.
- [x] One test asserts that the demo lists the tasks served by `GET /api/tasks`, and it passes.
- [x] The test fails when the demo's MSW handler is removed.

## Proof

_Built on:_ 9796792e91d95c2012ca1c6a22661be63b287028

- The demo has an `e2e` target added by `ng add playwright-ng-schematics` — diff: `angular.json:102`, `e2e` on the `playwright-ng-schematics:playwright` builder, with the collection registered at `angular.json:6` · not driven: config only
- `e2e` starts the demo dev server itself and runs headless in Chromium — diff: `angular.json:105` `devServerTarget: "demo:serve"`, `playwright.config.ts:34` `headless: true`, `playwright.config.ts:40` the only project is `chromium`; `pnpm e2e` (which builds the library first, `package.json:10`) served the demo on :4200 and left no server behind · not driven: no **Run the app** fact; the e2e run is the walk
- One test asserts that the demo lists the tasks served by `GET /api/tasks`, and it passes — test: `e2e/tasks.spec.ts` › `the demo lists the tasks GET /api/tasks serves through its MSW worker`, passing
- The test fails when the demo's MSW handler is removed — test: `e2e/tasks.spec.ts` › `the demo lists the tasks GET /api/tasks serves through its MSW worker`; with `handlers` set to `[]` in `@gyro/mocks`, `pnpm e2e` exited 1 on `toHaveText` (no list items), and passed again once the file was restored
