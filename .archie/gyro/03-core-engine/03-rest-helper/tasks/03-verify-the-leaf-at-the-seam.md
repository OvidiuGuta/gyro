# 03 — Verify the leaf at the seam

**Epic:** 3.3
**Status:** done
**Label:** ready-for-agent
**Blocked by:** #1, #2
**Integration:** this Task
**Builds:** Seam 1 (public API in Vitest + TestBed with custom `Subscribable`s and real Angular `HttpClient` via `HttpTestingController` and MSW `withFetch()`) and Seam 2 (existing Playwright task e2e suite on the demo).

**Demoable outcome:** Every story in the `3.3` Spec holds end to end across the public `ng-gyro` API in Vitest (including real Angular `HttpClient` cancellation, error passthrough, interceptors, and MSW integration) and in Playwright against the `HttpClient`-backed demo, with all repo gates (`lint`, `typecheck`, `test`, `e2e`, `size`) passing.

- [x] Public-API Vitest + TestBed specs prove `Subscribable<T>` support across `defineQuery`, `defineMutation` and `defineAction` (async, sync, multi-emission immediate unsubscribe, empty completion error, error propagation, abort unsubscription, already-aborted skip, Standard Schema validation, and `expectTypeOf` inference) alongside real Angular `HttpClient` (`HttpTestingController` for cancellation, `HttpErrorResponse` passthrough and interceptors, plus `provideHttpClient(withFetch())` against `@gyro/mocks` via MSW).
- [x] The existing Playwright task e2e suite passes unchanged against the `HttpClient`-backed demo, and all repo gates (`lint`, `typecheck`, `test`, `e2e`, `size`) pass with `ng-gyro` under `4 kB` gzipped.

## Proof

_Built on:_ 8217f310bcc1bc8ff96b7a27c866b1fee4e35dda

- Public-API Vitest + TestBed specs prove `Subscribable<T>` support across `defineQuery`, `defineMutation` and `defineAction` (async, sync, multi-emission immediate unsubscribe, empty completion error, error propagation, abort unsubscription, already-aborted skip, Standard Schema validation, and `expectTypeOf` inference) alongside real Angular `HttpClient` (`HttpTestingController` for cancellation, `HttpErrorResponse` passthrough and interceptors, plus `provideHttpClient(withFetch())` against `@gyro/mocks` via MSW). — test: `projects/ng-gyro/src/public-api.spec.ts` › `Subscribable handlers at the public API` (5 tests) & `Angular HttpClient handlers at the public API` (2 tests), passing
- The existing Playwright task e2e suite passes unchanged against the `HttpClient`-backed demo, and all repo gates (`lint`, `typecheck`, `test`, `e2e`, `size`) pass with `ng-gyro` under `4 kB` gzipped. — test: `e2e/tasks.spec.ts` (5/5 Playwright tests passing unchanged), `pnpm lint`, `pnpm typecheck`, `pnpm test` (169/169), `pnpm e2e` (5/5), and `pnpm size` (`3.06 kB` / `4 kB` gzipped), passing
