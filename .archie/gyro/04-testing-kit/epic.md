# Testing kit

**Status:** ready-for-review

`ng-gyro/testing`: a component testing harness addressed by definition reference (declarative stubs and imperative pending/flush/error control over the real `QueryEngine`), plus a lightweight direct runner for unit-testing query, mutation, and action definitions without touching internal `.setup`.

## Decisions

- `ng-gyro/testing` ships two surfaces: a component testing harness addressed by definition reference, and a direct, cache-free definition test helper for unit-testing definitions without touching `.setup`.
- The component harness runs the real `QueryEngine` and intercepts execution at the definition handler boundary, preserving caching, deduplication, `SKIP`, `injectGyro().reset()`, and tag invalidation.
- The component harness supports both declarative stubs/handlers and imperative pending/flush/error/verify control across queries, mutations, and actions.
- Unstubbed definitions are captured as pending calls by default (strict isolation: real handlers never run and network calls never escape).
- Setup Factories still run in the component harness so real `tags` and `invalidates` are evaluated; any DI service a Setup Factory injects must be provided in `TestBed` (never called).
- Mocked responses in the component harness bypass Standard Schema validation (accepting typed `TData` outputs); schema validation runs for real in the definition test helper.
- The definition test helper runs a definition's Setup Factory directly in `TestBed` (cache-free), invoking the handler with real `Subscribable` bridging, schema validation, and optional `AbortSignal`, and exposing resolved `tags` / `invalidates`.
