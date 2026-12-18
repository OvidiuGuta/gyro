# 04 — Definitions inject services

**Epic:** 3.1
**Status:** done
**Label:** ready-for-agent
**Blocked by:** #3
**Integration:** deferred to #9
**Builds:** Contract: `defineQuery(() => config)`, the Setup Factory run in the root injector on first use and cached per root injector; the definition object holds no state. Data: the cache per root injector. Structure: the engine service owning the Setup Factory results.

**Demoable outcome:** The demo's `byId` query is defined with a Setup Factory that injects a service, and the task page works as before.

- [x] A query defined with `defineQuery(() => config)` can call `inject()` inside its factory, and its args and data types are inferred from the returned config.
- [x] The factory runs once per root injector, on first use, however many components use the query.
- [x] Two root injectors (for example two TestBeds) each run the factory once and hold separate caches: data cached in one is not seen in the other.
- [x] A definition that is never used never runs its factory.

## Proof

_Built on:_ 1d231ff

- A query defined with `defineQuery(() => config)` can call `inject()` and infers args and data from the returned config — test: `projects/ng-gyro/src/lib/inject-query.spec.ts` › `defineQuery with a Setup Factory` › `lets the factory inject a service, inferring args and data from the returned config`, passing under `pnpm typecheck`; `projects/demo/src/app/tasks/tasks.api.spec.ts` › `tasks.byId`, passing · app: opened `/tasks/3` → "Build the core engine" rendered through `byId`'s factory, which injects `ApiClient`.
- The factory runs once per root injector, on first use, however many components use the query — test: `projects/ng-gyro/src/lib/inject-query.spec.ts` › `defineQuery with a Setup Factory` › `runs the factory once, on first use, however many components use the query`, passing.
- Two root injectors each run the factory once and hold separate caches — test: `projects/ng-gyro/src/lib/inject-query.spec.ts` › `defineQuery with a Setup Factory` › `runs the factory once per root injector, each holding its own cache`, passing.
- A definition that is never used never runs its factory — test: `projects/ng-gyro/src/lib/inject-query.spec.ts` › `defineQuery with a Setup Factory` › `never runs the factory of a definition no component uses, nor of one held back by SKIP`, passing.
