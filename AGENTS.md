# Gyro

Gyro (`ng-gyro`) is an Angular library that gives any backend API one reactive, real-time-feeling interface. You define queries, mutations and actions once, components read them as signals, and the engine keeps every query fresh.

## Values

**Inference over ceremony.** Types flow from the definitions you write. No codegen and no generics at the call site; runtime validation is optional, through Standard Schema.

**Signals only.** Angular 22+, zoneless. No RxJS in Gyro's code, and nothing a consumer has to subscribe to or clean up.

**One sync primitive.** Tag invalidation keeps everything fresh: mutations, polling, SSE and WS all invalidate. Direct cache writes are the one optional exception (ADR-0001).

**Every byte earns its place.** A dependency must save far more than it weighs, and `size-limit` holds each entry point to a budget.

**Correct under races.** Overlapping fetches, invalidations and rollbacks never drop a server update or overwrite newer data. A race is a bug, not an edge case.

## Project facts

- **Package manager:** pnpm
- **Lint:** `pnpm lint`
- **Typecheck:** `pnpm typecheck`
- **Test:** `pnpm test` (Vitest on Node with jsdom)
- **Test e2e:** `pnpm e2e` (Playwright against the demo app, specs in `e2e/`)
- **Build:** `pnpm build`
- **Size:** `pnpm size`
- **Run the app:** `pnpm start`, the demo app served on http://localhost:4200
- **Branch convention:** `feat/<slug>` off `main`, type-prefixed: `feat/`, `fix/`, `chore/`, `refactor/`, `proto/`
- **Commit convention:** conventional commits, with the plan reference in the subject when there is one, e.g. `feat(demo): 3#2 demo shows synced tasks`
- **Coding standards:** [STANDARDS.md](STANDARDS.md), binding for all code written in this repo

## Mock backend

MSW is the only fake backend. `projects/mocks` holds one private set of handlers on the task domain, shared by the demo app (its browser worker in `projects/demo/public`), Vitest (`projects/mocks/src/node-setup.ts`) and Playwright (through the demo's worker). MSW's SSE does not run in Node, so real transports are proven only by Playwright against the demo (ADR-0002).
