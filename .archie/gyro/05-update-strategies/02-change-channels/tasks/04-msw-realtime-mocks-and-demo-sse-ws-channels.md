# 04 — MSW realtime mocks, demo SSE/WS channels, and simulation toolbar

**Epic:** 5.2
**Status:** todo
**Label:** ready-for-agent
**Blocked by:** #2
**Integration:** deferred to #5
**Builds:** Browser-only `realtimeHandlers` export on `@gyro/mocks` (`GET /api/events` SSE with short retry, `/ws/updates` WebSocket, and `POST /api/sim/sse-update`, `/api/sim/sse-burst`, `/api/sim/sse-drop`, `/api/sim/ws-push` against the shared `taskStore` while keeping `handlers` HTTP-only for Node Vitest), demo SSE (`EventSource`) and WebSocket (`WebSocket`) `defineChannel` definitions registered in the demo root via `provideGyro({ channels })`, browser MSW worker registration of `...handlers, ...realtimeHandlers`, and a visible realtime simulation toolbar in the demo shell

**Demoable outcome:** Running the demo app opens real browser `EventSource` and `WebSocket` Change Channels against MSW and displays a realtime simulation toolbar where clicking each action demonstrates live SSE tag invalidation, 10x SSE burst coalescing into one refetch, real SSE drop and automatic reconnect catch-up, and WebSocket direct `setQueryData` updates with zero extra GET refetches, without breaking Node Vitest MSW tests.

- [ ] `@gyro/mocks` keeps `handlers` HTTP-only (so Vitest's Node MSW setup continues passing with zero regressions) and exports browser-only `realtimeHandlers` serving SSE (`GET /api/events`), WebSocket (`/ws/updates`), and simulation endpoints (`POST /api/sim/sse-update`, `POST /api/sim/sse-burst`, `POST /api/sim/sse-drop`, `POST /api/sim/ws-push`) backed by the shared in-memory `taskStore`.
- [ ] The demo app registers `...handlers, ...realtimeHandlers` in its browser MSW worker and registers both a real `EventSource` SSE channel (mapping invalidation events to `ctx.invalidate` and signaling `reconnect()` on subsequent `open` events after a drop) and a real `WebSocket` channel (mapping pushed tasks to `ctx.setQueryData` for both detail and list queries) via `provideGyro({ channels })`.
- [ ] The demo root shell displays visible realtime simulation controls for SSE single update, SSE 10x burst, SSE drop & reconnect, and WS task push, usable from both the task list and task detail views.
- [ ] Triggering SSE single update mutates a task on the mock server and pushes an SSE invalidation event so header counts, list, and detail views refresh live.
- [ ] Triggering SSE 10x burst mutates a task on the mock server and emits 10 rapid SSE invalidation events within the coalescing window, collapsing into at most one GET refetch and displaying the latest server state.
- [ ] Triggering SSE drop & reconnect mutates a task on the mock server without emitting an invalidation event and closes the active SSE stream, causing browser `EventSource` to auto-reconnect, fire `reconnect()`, and catch up with the missed task update.
- [ ] Triggering WS push mutates a task on the mock server and pushes the updated task over WebSocket, updating mounted header counts, task list, and task detail views immediately via `setQueryData` with zero extra GET requests.
