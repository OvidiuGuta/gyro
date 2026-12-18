# 03 — Add SSE invalidation with burst coalescing and WebSocket direct cache writes

**Epic:** 1
**Status:** done
**Label:** ready-for-agent
**Blocked by:** #2
**Integration:** deferred to #7
**Builds:** MSW realtime endpoints (`GET /api/events` SSE stream and `ws/updates` WebSocket channel); client-side SSE and WebSocket channel connectors mapping domain-level messages to `client.invalidate` and `client.setQueryData`; invalidation burst coalescing and in-flight trailing-refetch scheduling.

**Demoable outcome:** An SSE stream drives tag-based refetches while coalescing rapid invalidation bursts into a single refetch, and a WebSocket channel writes domain updates directly into cached query signals without issuing a REST refetch.

- [x] Connecting the SSE channel receives `{ type: 'invalidate', tags }` events from the MSW SSE handler and refetches every active query matching those tags.
- [x] A burst of 10 rapid SSE invalidation events within 50ms for the same tag coalesces into at most one REST refetch when idle, or at most one trailing refetch when a fetch is already in flight.
- [x] Connecting the WebSocket channel receives domain update messages (such as task updates) from the MSW WebSocket handler and maps them via `client.setQueryData` to update subscribed query signals immediately with zero REST refetch.
- [x] Disconnecting SSE and WebSocket channels stops further updates cleanly without leaking listeners.
- [x] The structured timeline distinguishes SSE invalidation arrivals, coalesced bursts, WebSocket direct cache writes and resulting REST fetches.

## Proof

_Built on:_ 0fa3569d5549c85b95432e034cfddee3122d120d

- Connecting the SSE channel receives `{ type: 'invalidate', tags }` events from the MSW SSE handler and refetches every active query matching those tags — test: `src/engine/realtime.spec.ts` › `connects to MSW SSE /api/events and refetches every active query matching invalidated tags`, passing
- A burst of 10 rapid SSE invalidation events within 50ms for the same tag coalesces into at most one REST refetch when idle, or at most one trailing refetch when a fetch is already in flight — test: `src/engine/realtime.spec.ts` › `coalesces a burst of 10 rapid SSE invalidations within 50ms into at most 1 REST refetch when idle` and `coalesces a burst of 10 rapid SSE invalidations within 50ms into at most 1 trailing refetch when a fetch is already in flight`, passing
- Connecting the WebSocket channel receives domain update messages from the MSW WebSocket handler and maps them via `client.setQueryData` to update subscribed query signals immediately with zero REST refetch — test: `src/engine/realtime.spec.ts` › `receives WebSocket domain updates from MSW ws/updates and updates subscribed query signals via setQueryData with zero REST refetch` and `supports direct setQueryData on zero-arg and parameterized queries without triggering a fetch`, passing
- Disconnecting SSE and WebSocket channels stops further updates cleanly without leaking listeners — test: `src/engine/realtime.spec.ts` › `stops further SSE and WebSocket updates cleanly after disconnect without leaking listeners`, passing
- The structured timeline distinguishes SSE invalidation arrivals, coalesced bursts, WebSocket direct cache writes and resulting REST fetches — test: `src/engine/realtime.spec.ts` › `distinguishes SSE invalidation arrivals, coalesced bursts, WebSocket direct cache writes, and resulting REST fetches in the structured timeline`, passing
