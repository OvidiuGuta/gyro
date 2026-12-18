# 04 — E2E on the demo

**Epic:** 2
**Status:** todo
**Label:** ready-for-agent
**Blocked by:** #3
**Integration:** deferred to #7
**Builds:** Structure: `ng e2e` runs Playwright against the demo dev server. Contract: the `e2e` root script. Dependencies: `playwright-ng-schematics` and `@playwright/test`, via `ng add playwright-ng-schematics`.

**Demoable outcome:** `e2e` starts the demo, drives it in Chromium, and passes a test asserting the page lists the tasks served by the in-app MSW worker.

- [ ] The demo has an `e2e` target added by `ng add playwright-ng-schematics`.
- [ ] `e2e` starts the demo dev server itself and runs headless in Chromium.
- [ ] One test asserts that the demo lists the tasks served by `GET /api/tasks`, and it passes.
- [ ] The test fails when the demo's MSW handler is removed.
