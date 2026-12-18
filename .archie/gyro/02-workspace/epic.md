# Workspace

**Status:** ready-for-review

The Angular CLI + pnpm workspace, wired and proven green before any engine code: the `ng-gyro` library with its first entry points, the demo app, one shared set of MSW handlers on the task domain, Vitest, Playwright, and CI on GitHub Actions.

## Decisions

- Wired skeleton: library, demo, Vitest, Playwright, MSW and CI are set up and each proven by one trivial check; no engine code.
- Library tests run in Vitest on Node with jsdom, for speed; real browser transports are covered by Playwright e2e only.
- Day-one entry points are `ng-gyro` and an empty `ng-gyro/testing`; transport entry points arrive with the Epic that decides them.
- The demo app is the dev playground and the only Playwright target; public docs and hosting wait for `08`.
- One private, shared set of MSW handlers on the spike's task domain serves the demo dev server, Vitest and Playwright; it starts with one endpoint, grows per Epic and never ships.
- GitHub Actions runs lint, typecheck, unit tests, library build, e2e and a bundle-size budget (loose now, tightened after `03`) on every PR; branch protection stays off for now.
- Tooling and settings follow Angular CLI defaults; `/archie-setup` layers project rules on top.

## Research

- `.archie/research/mock-backend-for-integration-tests.md` — which tool can mock REST, GraphQL, tRPC, SSE and WS without a backend
