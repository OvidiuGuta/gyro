# 03 — Add SSE invalidation with burst coalescing and WebSocket direct cache writes

**Epic:** 1
**Status:** todo
**Label:** ready-for-agent
**Blocked by:** #2
**Integration:** deferred to #7
**Builds:** MSW realtime endpoints (`GET /api/events` SSE stream and `ws/updates` WebSocket channel); client-side SSE and WebSocket channel connectors mapping domain-level messages to `client.invalidate` and `client.setQueryData`; invalidation burst coalescing and in-flight trailing-refetch scheduling.

**Demoable outcome:** An SSE stream drives tag-based refetches while coalescing rapid invalidation bursts into a single refetch, and a WebSocket channel writes domain updates directly into cached query signals without issuing a REST refetch.

- [ ] Connecting the SSE channel receives `{ type: 'invalidate', tags }` events from the MSW SSE handler and refetches every active query matching those tags.
- [ ] A burst of 10 rapid SSE invalidation events within 50ms for the same tag coalesces into at most one REST refetch when idle, or at most one trailing refetch when a fetch is already in flight.
- [ ] Connecting the WebSocket channel receives domain update messages (such as task updates) from the MSW WebSocket handler and maps them via `client.setQueryData` to update subscribed query signals immediately with zero REST refetch.
- [ ] Disconnecting SSE and WebSocket channels stops further updates cleanly without leaking listeners.
- [ ] The structured timeline distinguishes SSE invalidation arrivals, coalesced bursts, WebSocket direct cache writes and resulting REST fetches.
