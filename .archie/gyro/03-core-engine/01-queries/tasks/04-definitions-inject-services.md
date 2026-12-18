# 04 — Definitions inject services

**Epic:** 3.1
**Status:** todo
**Label:** ready-for-agent
**Blocked by:** #3
**Integration:** deferred to #9
**Builds:** Contract: `defineQuery(() => config)`, the Setup Factory run in the root injector on first use and cached per root injector; the definition object holds no state. Data: the cache per root injector. Structure: the engine service owning the Setup Factory results.

**Demoable outcome:** The demo's `byId` query is defined with a Setup Factory that injects a service, and the task page works as before.

- [ ] A query defined with `defineQuery(() => config)` can call `inject()` inside its factory, and its args and data types are inferred from the returned config.
- [ ] The factory runs once per root injector, on first use, however many components use the query.
- [ ] Two root injectors (for example two TestBeds) each run the factory once and hold separate caches: data cached in one is not seen in the other.
- [ ] A definition that is never used never runs its factory.
