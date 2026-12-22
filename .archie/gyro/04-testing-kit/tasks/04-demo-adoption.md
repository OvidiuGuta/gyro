# 04 — Demo adoption of `ng-gyro/testing`

**Epic:** 4
**Status:** todo
**Label:** ready-for-agent
**Blocked by:** #2, #3
**Integration:** deferred to #5
**Builds:** Demo task API test migration to `testDefinition` and isolated `TaskList` / `TaskDetail` component unit tests using `provideGyroTesting`, `stub` / `stubError`, and `GyroTestingController`

**Demoable outcome:** The demo app's task API unit tests use `testDefinition` with zero `.setup` access, and isolated unit tests for `TaskList` and `TaskDetail` drive loading, data, error, and save-then-invalidate states purely through `ng-gyro/testing` without MSW, while the existing `App` MSW integration specs and Playwright e2e suite remain green.

- [ ] The demo's task API unit tests for `tasks.list`, `tasks.byId`, and `tasks.update` use `testDefinition` instead of calling `TestBed.runInInjectionContext(def.setup)` or manually constructing `{ signal }` contexts, and no demo spec references the removed `NG_GYRO_TESTING` placeholder.
- [ ] Isolated `TaskList` component unit tests use `provideGyroTesting` and `GyroTestingController` to verify loading, rendered task items, and error states without MSW or real HTTP calls.
- [ ] Isolated `TaskDetail` component unit tests use `provideGyroTesting`, declarative stubs, and `GyroTestingController` to verify loading, task display, error states, and editing/saving a task triggering tag Invalidation and refetching the updated task without MSW.
- [ ] Existing `App` MSW integration tests and Playwright e2e tests continue to pass unchanged.
