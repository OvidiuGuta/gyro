# Sync model spike

**Status:** ready-for-review

A throwaway framework-free prototype of tag invalidation, exercising both runtime sync mechanics and authoring ergonomics across 8 real-world REST, SSE and WS scenarios on MSW. It ends by recording the confirmed or amended sync model as an ADR and keeping the prototype only on a `proto/` branch so workspace setup starts clean.

## Decisions

- Test tag invalidation alone, with likely weak spots named up front so the spike can fail and amend the model where needed.
- Evaluate both runtime sync mechanics and developer authoring ergonomics (inferred types, tag and invalidation declarations).
- Run 8 scenarios on one shared domain: 4 baseline (dedup/shared cache, mutation invalidating list/detail/count, polling, SSE stale-tag + WS direct cache write) and 4 stress cases (filtered over-invalidation, SSE event bursts, optimistic rollback vs in-flight refetch/SSE race, multi-page paginated list invalidation).
- Deliver both an interactive browser playground (real browser `EventSource` and `WebSocket` on MSW) and scripted scenario runs for deterministic assertions.
- Keep the spike framework-free TypeScript (no Angular setup); Angular DI and `DestroyRef` wiring wait for `03-core-engine`.
- On sign-off, record the confirmed or amended sync model as an ADR (with settled terms in `CONTEXT.md`), keep the throwaway code on a `proto/` branch for future reference, and remove it from the main branch so `02-workspace` starts clean.
