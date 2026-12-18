# 08 — Queries are SSR-safe

**Epic:** 3.1
**Status:** todo
**Label:** ready-for-agent
**Blocked by:** #2
**Integration:** deferred to #9
**Builds:** Structure: on the server (`PLATFORM_ID`) the engine service never calls a handler, so every ref stays `pending`.

**Demoable outcome:** A component using `injectQuery` renders on the server platform without calling any handler.

- [ ] On the server platform, `injectQuery` returns a ref with `status` `pending` and `data` `undefined`, and the handler is never called.
- [ ] A `SKIP` query on the server platform still reports `idle`.
- [ ] Nothing on the server platform throws or leaves a pending timer behind.
