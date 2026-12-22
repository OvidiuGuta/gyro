# Realtime change channels are transport-agnostic in core

Gyro does not ship SSE or WebSocket transport connectors (`ng-gyro/sse`, `ng-gyro/ws`). Instead, core `ng-gyro` provides a transport-agnostic channel primitive: the app owns the connection and protocol (EventSource, WebSocket, SignalR, etc.) and supplies a stream of events, while mapping each received event to tag invalidations or direct cache writes. We chose this over transport-specific connectors because real-world SSE and WebSocket payloads, framing, auth, and reconnect policies vary per backend, and keeping Gyro agnostic matches how query/mutation handlers already work (ADR-0003, ADR-0007). Decided while scoping Epic 5, 2026-12-22.

## Consequences

- No `ng-gyro/sse` or `ng-gyro/ws` secondary entry points are shipped; channels live in core `ng-gyro` within its size budget.
- Apps own connection URLs, auth handshakes, wire parsing, and transport-level reconnect backoff; Gyro owns channel lifecycle, invalidation coalescing, and post-reconnect catch-up semantics.
- The demo app and Playwright e2e tests still wire real `EventSource` and `WebSocket` sources against MSW to prove both transports end to end (ADR-0002).
