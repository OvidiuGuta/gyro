# 03 — Demo shows MSW-served tasks

**Epic:** 2
**Status:** done
**Label:** ready-for-agent
**Blocked by:** #2
**Integration:** deferred to #7
**Builds:** Structure: the `demo` application, created with the CLI's generator and default settings; the demo always starts the MSW browser worker before bootstrapping, with no environment switch, and serves the worker script as a static asset. Contract: the demo's root page lists the tasks it fetched; the demo imports `ng-gyro`.

**Demoable outcome:** `ng serve demo` opens a page listing the hardcoded tasks, served by `GET /api/tasks` through the in-app MSW worker, with no backend running.

- [x] The demo app serves with the CLI's dev server and runs zoneless.
- [x] Opening the demo shows the titles of the tasks from `@gyro/mocks`.
- [x] The browser's network log shows `GET /api/tasks` answered by the MSW worker.
- [x] The demo imports the `ng-gyro` placeholder export from the library project, not from a published package.
- [x] The demo starts MSW the same way in every build configuration.

## Proof

_Built on:_ c927b0eea172442bb698279df25101b42723b423

- The demo serves with the CLI's dev server and runs zoneless — diff: `angular.json:84`, `serve` on `@angular/build:dev-server`; no `polyfills` or `zone.js` anywhere in `angular.json` or `package.json` · not driven: AGENTS.md records no **Run the app** fact; #4's Playwright test runs it
- Opening the demo shows the task titles from `@gyro/mocks` — test: `projects/demo/src/app/app.spec.ts` › `App > lists the titles of the tasks served by GET /api/tasks`, passing
- The network log shows `GET /api/tasks` answered by the MSW worker — diff: `projects/demo/src/main.ts:8`, `setupWorker(...handlers).start()` runs before bootstrap; `mockServiceWorker.js` is served from `projects/demo/public` and lands in `dist/demo/browser` · not driven: AGENTS.md records no **Run the app** fact
- The demo imports the `ng-gyro` placeholder export from the library project — test: `projects/demo/src/app/app.spec.ts` › `App > shows the ng-gyro placeholder export`, passing; the import at `projects/demo/src/app/app.ts:3` resolves through `tsconfig.json:11` to the library's own build output
- The demo starts MSW the same way in every build configuration — diff: `projects/demo/src/main.ts:7`, the worker start has no environment switch and no file replacements exist in `angular.json` · not driven: AGENTS.md records no **Run the app** fact
