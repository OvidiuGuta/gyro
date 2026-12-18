# 08 — Queries are SSR-safe

**Epic:** 3.1
**Status:** done
**Label:** ready-for-agent
**Blocked by:** #2
**Integration:** deferred to #9
**Builds:** Structure: on the server (`PLATFORM_ID`) the engine service never calls a handler, so every ref stays `pending`.

**Demoable outcome:** A component using `injectQuery` renders on the server platform without calling any handler.

- [x] On the server platform, `injectQuery` returns a ref with `status` `pending` and `data` `undefined`, and the handler is never called.
- [x] A `SKIP` query on the server platform still reports `idle`.
- [x] Nothing on the server platform throws or leaves a pending timer behind.

## Proof

_Built on:_ ecb4c31

- On the server platform, `injectQuery` returns a ref with `status` `pending` and `data` `undefined`, and the handler is never called — test: `projects/ng-gyro/src/lib/inject-query.spec.ts` › `on the server platform` › `stays pending with no data, never calling the handler`, passing.
- A `SKIP` query on the server platform still reports `idle` — test: `projects/ng-gyro/src/lib/inject-query.spec.ts` › `on the server platform` › `reports idle while the args are SKIP, and pending without a call once they exist`, passing.
- Nothing on the server platform throws or leaves a pending timer behind — test: `projects/ng-gyro/src/lib/inject-query.spec.ts` › `on the server platform` › `throws nothing and leaves no timer behind, mounted or destroyed`, passing.
