# 03 — Demo shows MSW-served tasks

**Epic:** 2
**Status:** todo
**Label:** ready-for-agent
**Blocked by:** #2
**Integration:** deferred to #7
**Builds:** Structure: the `demo` application, created with the CLI's generator and default settings; the demo always starts the MSW browser worker before bootstrapping, with no environment switch, and serves the worker script as a static asset. Contract: the demo's root page lists the tasks it fetched; the demo imports `ng-gyro`.

**Demoable outcome:** `ng serve demo` opens a page listing the hardcoded tasks, served by `GET /api/tasks` through the in-app MSW worker, with no backend running.

- [ ] The demo app serves with the CLI's dev server and runs zoneless.
- [ ] Opening the demo shows the titles of the tasks from `@gyro/mocks`.
- [ ] The browser's network log shows `GET /api/tasks` answered by the MSW worker.
- [ ] The demo imports the `ng-gyro` placeholder export from the library project, not from a published package.
- [ ] The demo starts MSW the same way in every build configuration.
