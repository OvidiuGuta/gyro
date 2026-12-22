# 04 — Demo adoption of `ng-gyro/testing`

**Epic:** 4
**Status:** done
**Label:** ready-for-agent
**Blocked by:** #2, #3
**Integration:** deferred to #5
**Builds:** Demo task API test migration to `testDefinition` and isolated `TaskList` / `TaskDetail` component unit tests using `provideGyroTesting`, `stub` / `stubError`, and `GyroTestingController`

**Demoable outcome:** The demo app's task API unit tests use `testDefinition` with zero `.setup` access, and isolated unit tests for `TaskList` and `TaskDetail` drive loading, data, error, and save-then-invalidate states purely through `ng-gyro/testing` without MSW, while the existing `App` MSW integration specs and Playwright e2e suite remain green.

- [x] The demo's task API unit tests for `tasks.list`, `tasks.byId`, and `tasks.update` use `testDefinition` instead of calling `TestBed.runInInjectionContext(def.setup)` or manually constructing `{ signal }` contexts, and no demo spec references the removed `NG_GYRO_TESTING` placeholder.
- [x] Isolated `TaskList` component unit tests use `provideGyroTesting` and `GyroTestingController` to verify loading, rendered task items, and error states without MSW or real HTTP calls.
- [x] Isolated `TaskDetail` component unit tests use `provideGyroTesting`, declarative stubs, and `GyroTestingController` to verify loading, task display, error states, and editing/saving a task triggering tag Invalidation and refetching the updated task without MSW.
- [x] Existing `App` MSW integration tests and Playwright e2e tests continue to pass unchanged.

## Proof

_Built on:_ b1de95f96fe2e30cb41bc4a50d347c78f4992d99

- Demo task API unit tests (`tasks.list`, `tasks.byId`, `tasks.update`) use `testDefinition` with zero `.setup` or `NG_GYRO_TESTING` references — test: `projects/demo/src/app/tasks/tasks.api.spec.ts` › `tasks.list`, `tasks.byId`, `tasks.update` (13 tests) and `projects/demo/src/app/app.spec.ts` › `App routes > resolves the ng-gyro/testing secondary entry point by package name`, passing
- Isolated `TaskList` component unit tests use `provideGyroTesting` and `GyroTestingController` for loading, rendered task items, and error states without MSW — test: `projects/demo/src/app/tasks/task-list/task-list.spec.ts` › `TaskList > shows a loading state while pending, then the rendered task titles when flushed`, `links each task to its page`, and `shows an error instead of the tasks when loading fails`, passing
- Isolated `TaskDetail` component unit tests use `provideGyroTesting`, declarative stubs, and `GyroTestingController` for loading, display, error, and edit/save tag Invalidation refetching without MSW — test: `projects/demo/src/app/tasks/task-detail/task-detail.spec.ts` › `TaskDetail > shows a loading state while pending, then the task with its id, and links back to the list`, `shows an error when loading the task fails`, `saves an edited title, triggers tag invalidation, and refetches the updated task`, and `toggles the task status and refetches the updated task`, passing
- Existing `App` MSW integration tests and Playwright e2e tests continue to pass unchanged — test: `projects/demo/src/app/app.spec.ts` (6 tests) and `e2e/tasks.spec.ts` (5 Playwright tests via `pnpm e2e`), passing
