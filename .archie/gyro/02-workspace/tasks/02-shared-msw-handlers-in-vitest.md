# 02 — Shared MSW handlers, intercepted in Vitest

**Epic:** 2
**Status:** done
**Label:** ready-for-agent
**Blocked by:** #1
**Integration:** deferred to #7
**Builds:** Data: one MSW endpoint serving a short hardcoded `Task[]` on the spike's model. Contract: `@gyro/mocks` exports the handler list and the `Task` type; its only handler is `GET /api/tasks` → `Task[]`. Structure: `@gyro/mocks` is plain TypeScript behind a tsconfig path alias, with no build target, never imported by the library's source; the library's test target loads a setup file running `msw/node`'s `setupServer` with `@gyro/mocks`, resetting handlers after each test and failing on unhandled requests. Dependencies: `msw` 3.

**Demoable outcome:** A library unit test fetches `GET /api/tasks` and receives the hardcoded tasks from `@gyro/mocks` through `msw/node` under jsdom.

- [x] `@gyro/mocks` resolves from library tests without a build step.
- [x] `GET /api/tasks` returns a short list of tasks shaped `{ id, title, status: 'open' | 'done', updatedAt, version }`.
- [x] A library test fetching `GET /api/tasks` passes with the mocked tasks.
- [x] A test making a request no handler matches fails.
- [x] The built `ng-gyro` package contains nothing from `@gyro/mocks`.

## Proof

_Built on:_ 525e83130ca9b5714a8c5fd9bfa6f3d61799f8c5

- `@gyro/mocks` resolves from library tests without a build step — test: `projects/ng-gyro/test-setup.spec.ts` › `library test setup > serves GET /api/tasks from @gyro/mocks`, passing; the alias at `tsconfig.json:13` points at the `.ts` source
- `GET /api/tasks` returns a short list shaped `{ id, title, status, updatedAt, version }` — test: `projects/ng-gyro/test-setup.spec.ts` › `library test setup > serves GET /api/tasks from @gyro/mocks`, passing; the shape is typed at `projects/mocks/src/index.ts:8`
- A library test fetching `GET /api/tasks` passes with the mocked tasks — test: `projects/ng-gyro/test-setup.spec.ts` › `library test setup > serves GET /api/tasks from @gyro/mocks`, passing
- A request no handler matches fails — test: `projects/ng-gyro/test-setup.spec.ts` › `library test setup > fails a request no handler matches`, passing; it asserts MSW's own error strategy message (`onUnhandledFrame: 'error'`, the MSW 3 name, at `projects/ng-gyro/test-setup.ts:8`)
- The built `ng-gyro` package contains nothing from `@gyro/mocks` — diff: `projects/ng-gyro/tsconfig.lib.json:10` excludes the setup file and no library source imports the mocks; after a clean `pnpm build`, `dist/` holds no match for `msw`, `api/tasks`, `gyro/mocks`, `HttpResponse` or `setupServer` · not driven: no app in this Task
