# The engine is data-source agnostic

A query, mutation or action definition wraps any async function, `(args, ctx) => Promise<T>`, and the engine never performs a request itself. REST support ships as a typed HTTP helper the user calls inside that function, not as an adapter the engine calls. We chose this over definitions that declare a call (`rest.get('/api/tasks/:id')`) executed by a pluggable adapter, because any async function lets users call any backend, SDK or local source without waiting for Gyro to support it. Declared calls and GraphQL or tRPC support can come later as helpers built on top. Decided while scoping Epic 3, 2026-12-18.

## Consequences

- The root Epic's "typed fake adapter" in `ng-gyro/testing` cannot swap an engine adapter, because none exists. Epic 4 fakes definitions or the helper instead.
- The engine cannot see URLs or HTTP methods, so cross-cutting behaviour (base URL, auth headers, error mapping) lives in the helper's configuration, not in the engine.
