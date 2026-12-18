# Workspace toolchain: CLI defaults plus three tools

The workspace follows Angular CLI 22 defaults, including unit tests in Vitest on Node with jsdom. We chose that over Vitest Browser Mode, which the spike used, because test speed matters more. On top of the defaults we add three tools. MSW provides one shared set of handlers. Playwright is added through `playwright-ng-schematics`, the route `ng e2e` itself suggests. `size-limit` with `@size-limit/preset-small-lib` measures the library, because the CLI's `budgets` only exist on the application builder.

## Consequences

- MSW's `sse()` does not start in Node without a global `EventSource`, so library tests cannot exercise SSE through it. Real browser transports are proven only by Playwright against the demo app.
- Playwright mocks through the demo's own MSW worker rather than `@msw/playwright`, whose `page.route()` path has not been verified for streamed SSE.
- The size budget measures each `ng-gyro` entry point after tree-shaking, with Angular external. It does not measure the demo bundle, where Angular would hide Gyro's growth.
