# 02 — Shared MSW handlers, intercepted in Vitest

**Epic:** 2
**Status:** todo
**Label:** ready-for-agent
**Blocked by:** #1
**Integration:** deferred to #7
**Builds:** Data: one MSW endpoint serving a short hardcoded `Task[]` on the spike's model. Contract: `@gyro/mocks` exports the handler list and the `Task` type; its only handler is `GET /api/tasks` → `Task[]`. Structure: `@gyro/mocks` is plain TypeScript behind a tsconfig path alias, with no build target, never imported by the library's source; the library's test target loads a setup file running `msw/node`'s `setupServer` with `@gyro/mocks`, resetting handlers after each test and failing on unhandled requests. Dependencies: `msw` 3.

**Demoable outcome:** A library unit test fetches `GET /api/tasks` and receives the hardcoded tasks from `@gyro/mocks` through `msw/node` under jsdom.

- [ ] `@gyro/mocks` resolves from library tests without a build step.
- [ ] `GET /api/tasks` returns a short list of tasks shaped `{ id, title, status: 'open' | 'done', updatedAt, version }`.
- [ ] A library test fetching `GET /api/tasks` passes with the mocked tasks.
- [ ] A test making a request no handler matches fails.
- [ ] The built `ng-gyro` package contains nothing from `@gyro/mocks`.
