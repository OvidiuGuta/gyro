# 03 — Verify the leaf at the seam

**Epic:** 3.3
**Status:** todo
**Label:** ready-for-agent
**Blocked by:** #1, #2
**Integration:** this Task
**Builds:** Seam 1 (public API in Vitest + TestBed with custom `Subscribable`s and real Angular `HttpClient` via `HttpTestingController` and MSW `withFetch()`) and Seam 2 (existing Playwright task e2e suite on the demo).

**Demoable outcome:** Every story in the `3.3` Spec holds end to end across the public `ng-gyro` API in Vitest (including real Angular `HttpClient` cancellation, error passthrough, interceptors, and MSW integration) and in Playwright against the `HttpClient`-backed demo, with all repo gates (`lint`, `typecheck`, `test`, `e2e`, `size`) passing.

- [ ] Public-API Vitest + TestBed specs prove `Subscribable<T>` support across `defineQuery`, `defineMutation` and `defineAction` (async, sync, multi-emission immediate unsubscribe, empty completion error, error propagation, abort unsubscription, already-aborted skip, Standard Schema validation, and `expectTypeOf` inference) alongside real Angular `HttpClient` (`HttpTestingController` for cancellation, `HttpErrorResponse` passthrough and interceptors, plus `provideHttpClient(withFetch())` against `@gyro/mocks` via MSW).
- [ ] The existing Playwright task e2e suite passes unchanged against the `HttpClient`-backed demo, and all repo gates (`lint`, `typecheck`, `test`, `e2e`, `size`) pass with `ng-gyro` under `4 kB` gzipped.
