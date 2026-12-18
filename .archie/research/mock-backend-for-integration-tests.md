# Mock backend for integration tests

**Question.** To integration-test an Angular data library against REST, GraphQL, tRPC, SSE and WebSocket, which existing tool can stand in for a real backend without hand-writing one? Does one tool cover all five, in both the browser (Angular dev server, Playwright) and Node (Vitest)?

**Decision waiting on it** (not made here): add an `apps/test-api` project, use a mocking library, or run a tiny real server.

**Checked on** 2026-12-18. Versions come from the npm registry and tagged GitHub sources. The Gyro repo is empty (no `package.json`, no lockfile), so nothing is pinned yet.

## Answer

Mock Service Worker (MSW) 3.x is the only tool found that covers all five transports with one handler model. It covers four of them natively (`http`, `graphql` including subscriptions, `ws`, `sse`). tRPC comes from a community add-on, and the only add-on that supports MSW 3 and tRPC subscriptions is small and new. Coverage is uneven across environments:

- **Native SSE mocking (`sse()`) refuses to start in plain Node.** It throws if there is no global `EventSource`, and Node only ships one behind an experimental flag.
- **Playwright support goes through `page.route()`.** Whether streamed SSE survives that path is not documented.

Mocks reproduce wire behaviour well, including reconnects driven by the client. They cannot test real sockets, a real server process, or one server state shared by several tabs.

## Coverage matrix (MSW 3.0.11)

| Transport | MSW API | Since | Browser (`setupWorker`) | Node (`setupServer`, Vitest) |
|---|---|---|---|---|
| REST | `http` | 1.x | yes | yes |
| GraphQL query/mutation | `graphql` (now `msw/graphql`) | 0.x | yes | yes |
| GraphQL subscriptions | `graphql.link(url).subscription()` | **3.0.0** | yes (over WS) | yes (over WS) |
| WebSocket | `ws.link(url)` (`msw/ws`) | **2.6.0** (2024-10-29) | yes | yes (global `WebSocket` only) |
| SSE | `sse()` (`msw/sse`) | **2.12.0** (2025-11-05) | yes | **only if a global `EventSource` exists** |
| tRPC | community add-on (below) | n/a | via add-on | via add-on |

Sources:
- Release notes `mswjs/msw` v2.6.0: "support mocking WebSocket APIs (#2011)".
- v2.12.0: "support server-sent events (SSE) (#2299)".
- v3.0.0 (2026-09-28): "Support GraphQL subscriptions (#285, #2763)", "`graphql` is now exported as `msw/graphql`", "WebSocket `connection` life cycle event has been renamed to `websocket:connection`", "`onUnhandledRequest` option has been renamed to `onUnhandledFrame`", ESM-only, Node >= 22 (package `engines`: `>=22.12.0`), TypeScript >= 5.9.
- npm `msw` latest is 3.0.11 (2026-12-15), with exports `./http ./graphql ./ws ./sse ./node ./browser ./vite`.

### Details that matter

- **WebSocket mechanism.** MSW patches the global WHATWG `WebSocket` class. It does not go through the Service Worker, so it works the same in the page and in Node. The `ws` npm client and Undici used directly are seen only as HTTP `Upgrade` requests, not as WebSocket connections. Source: `@mswjs/interceptors` README, `WebSocketInterceptor` section. The library must use the global `WebSocket` for MSW to mock it in Node.
- **WebSocket API.** It covers `client.send`, `client.close(code, reason)` (any code, including 1003 and 4000), `link.clients`, `link.broadcast`, `link.broadcastExcept`, and `server.connect()` to pass through to a real server. Connections are mock-first and not opened by default. Source: mswjs.io/docs/api/ws and the interceptors README.
- **Several tabs.** In the browser, the list of WebSocket clients is shared across tabs through IndexedDB plus a `BroadcastChannel`, so `link.clients` and `broadcast` reach clients in other tabs. Source: `src/ws/websocket-client-manager.ts` at v3.0.11. The *data* a handler reads is per tab unless you share it yourself (inference: resolvers run in each page's JS context).
- **SSE handler.** The constructor runs `invariant(typeof EventSource !== 'undefined', ...)`. The predicate matches only when the request header is exactly `accept: text/event-stream`. Source: `src/sse/sse.ts` at v3.0.11. The docs say: "The `EventSource` API isn't currently supported in Node.js, limiting the SSE interception to the browser" (mswjs.io/docs/sse). In Node, `EventSource` is experimental and needs `--experimental-eventsource` (added in v22.3.0, Stability 1, Node globals docs). Ways round it, none verified end to end:
  - Run Vitest Browser Mode.
  - Set a global `EventSource` from the fetch-based `eventsource` package (v5.1.7, needs Node >= 22.12; MSW intercepts `fetch`).
  - Have the library read SSE with `fetch` plus a stream parser, and mock it with a plain `http` handler that returns a `ReadableStream`. The docs say SSE "is still a regular HTTP connection ... you can intercept and mock with the `http` namespace".
- **SSE API.** `client.send({ id, event, data })`, `client.send({ retry })`, `client.error()`, `client.close()`, and `server.connect()` for passthrough (mswjs.io/docs/api/sse).
- **GraphQL subscriptions.** Supported over WebSocket only. The docs say: "Only GraphQL subscriptions using the WebSocket protocol are supported." The protocol in source is `graphql-transport-ws`, the one the `graphql-ws` library uses (`connection_init`, `subscribe`, `next`, `complete`, `ping`/`pong`). There are `subscription.publish`, `.from(asyncIterable)`, `.error`, `.complete` and `.passthrough`. GraphQL over SSE (`graphql-sse`, Yoga's default SSE transport) is **not** handled by `graphql`. It would need a hand-written `sse` or `http` handler. Sources: mswjs.io/docs/api/graphql and `src/graphql/graphql-subscription.ts` at v3.0.11.

## tRPC add-ons (tRPC latest: `@trpc/server` 11.37.1)

| Package | Latest | MSW peer | Subscriptions / batching | Health |
|---|---|---|---|---|
| `msw-trpc` | 2.0.1 (2025-07-15) | `^2.0.0` (**no MSW 3**) | Neither. Only `httpLink` and `splitLink` exist in `src/links.ts`. WS support issue #47 is open. | ~104k weekly downloads; last push 2025-07-15 |
| `@knufle/msw-trpc` | 3.3.0 (2026-11-30) | `^2.4.9 \|\| ^3.0.0` | Neither ("Batching and subscriptions remain unsupported", upstream issue #53) | Maintenance fork; 91 weekly downloads |
| `trpc-msw` | 4.24.1 (2026-12-17) | `^3.0.11`, `@trpc/server ^11.36.15` | README claims batching, transformer, and subscriptions over SSE and WebSocket, answered by "tRPC's own handlers" | Created 2026-09-29; one maintainer; part of the `Esposter/Esposter` monorepo; 663 weekly downloads |

Unsettled: `trpc-msw`'s claims come only from its README. Nothing here confirms them by running it. Its tRPC-over-SSE path in Node runs into the same `EventSource` limit as above. tRPC's `httpSubscriptionLink` uses `EventSource` and takes an `EventSource` ponyfill option for non-web environments (trpc.io/docs/client/links/httpSubscriptionLink).

## Does MSW behave realistically for streaming and reconnects?

- **SSE in the browser.** The real `EventSource` talks to a mocked HTTP stream. Auto-reconnect, `retry:` and `Last-Event-ID` are handled by the real client, and each reconnect runs the handler again. MSW's own passthrough `EventSource` (`ObservableEventSource`) also implements a 2000 ms default reconnect delay and resends `last-event-id`. Source: `src/sse/sse.ts`. To test a server-side drop, call `client.error()` or `client.close()`.
- **WebSocket.** `client.close(code)` simulates a server close. A reconnect is a new `WebSocket` construction, which fires the connection event again. That is inferred from the interceptor's "Whenever a WebSocket instance is constructed, the `connection` event is emitted"; the docs do not describe reconnect flows.
- **What mocks cannot test.** Real TCP or TLS, proxies, HTTP/2 and buffering, backpressure, a server process crashing or restarting, the dev-server proxy config, or one authoritative state shared across tabs and processes.

## Playwright and the Angular dev server

- **In-app worker.** Start `setupWorker` from an Angular dev-only bootstrap and serve `mockServiceWorker.js` as an asset. All namespaces work in the page. MSW 3 also ships a Vite plugin (`msw/vite`). Unsettled: whether it plugs into the Angular CLI's Vite-based dev server; not checked.
- **`@msw/playwright` 0.7.0** (official, peer `msw >=3`). It routes through `page.route()` and `context.routeWebSocket()`, so no worker script is needed, and it supports "all namespaces (`http`, `graphql`, `ws`, ...)". The README says: "any `page.route()` limitations now affect this library", and relative `ws.link` URLs resolve against the latest page. Unsettled: whether streamed SSE goes through `page.route()` without buffering. The README does not say.

## Shared mock data

`@msw/data` 1.1.10 (2026-12-17) is the maintained successor of `@mswjs/data`, whose last release was 0.16.2 in 2024. It gives MSW handlers an in-memory model to query, so REST, GraphQL, tRPC, SSE and WS handlers can share one store.

## Alternative: a tiny real server

A single Node process with one in-memory store:

- `graphql-yoga` 6.2.0 serves queries and SSE subscriptions out of the box ("distinct connections mode") and has an in-memory `createPubSub`. WS subscriptions are not built in; they are added with `graphql-ws` (6.5.0) `useServer` on `ws` (Yoga subscriptions docs).
- `@trpc/server` 11.37.1 serves HTTP, batching and SSE subscriptions through its HTTP/fetch adapters, and WS through `applyWSSHandler` on `ws`.
- Native SSE and WS endpoints are a few lines each on `node:http` + `ws`, Fastify 5.12 + `@fastify/websocket` 11.3, or Hono 5.0.3 (`hono/streaming`, `hono/ws`). Hono 5 moved its runtime adapters out of core (v5.0.0 release notes). Unsettled: `@hono/node-ws` 1.3.2 still declares peer `hono ^4.6.0`, so the Hono 5 + Node WS pairing was not confirmed.

Rough size (my estimate, not sourced): about 150 to 250 lines for the store, one router per transport, and start/stop helpers. Vitest `globalSetup` and the Playwright `webServer` can both start it.

What it tests that mocks cannot: real sockets and ports, a real reconnect after killing or restarting the server, the Angular dev-server proxy, and several tabs or browser contexts seeing one authoritative state. It also exercises the real `graphql-sse`, `graphql-ws` and tRPC server protocols, rather than MSW's or an add-on's version of them.

Its cost: one more project to maintain, and a port or lifecycle to manage in CI. Library users cannot reuse it in their own tests.

## The consumer-testing angle

MSW is the de facto JS network mocking tool, with about 39.9M weekly downloads (npm downloads API, week to 2026-12-16). It runs the same handlers in the browser, Node, Vitest Browser Mode and Playwright. If Gyro ships MSW handlers or handler factories for its transports, consumers can reuse them in their own tests. A private test server gives consumers nothing.

These facts point both ways:
- MSW's gaps sit exactly at the edges a data library cares about: SSE in Node, GraphQL over SSE, tRPC subscriptions through a young add-on, and Playwright SSE.
- A real server leaves consumers without a mocking story.

The two options can be combined. Choosing between them is the user's call.

## Unsettled

- `trpc-msw` behaviour beyond its README.
- Streamed SSE through `@msw/playwright` (`page.route()`).
- `sse()` in Node with a polyfilled or flag-enabled `EventSource`. Node's built-in one is Undici-based and may not go through the patched global `fetch`.
- `msw/vite` with the Angular CLI dev server.
- Hono 5 with Node WebSockets (peer range mismatch).
- Standalone mock servers such as Mockoon, which has had WebSocket routes since v9.0.0 (mockoon.com/releases/9.0.0). No source found that it supports GraphQL subscriptions, SSE or tRPC.

## Sources

- npm registry metadata, read 2026-12-18: msw, msw-trpc, @knufle/msw-trpc, trpc-msw, @msw/playwright, @msw/data, @mswjs/data, @trpc/server, graphql-yoga, graphql-ws, hono, @hono/node-ws, fastify, @fastify/websocket, eventsource.
- GitHub releases `mswjs/msw` v2.6.0, v2.12.0, v2.13.0, v3.0.0.
- Source `mswjs/msw@v3.0.11`: `src/sse/sse.ts`, `src/graphql/graphql-subscription.ts`, `src/graphql/graphql.ts`, `src/ws/websocket-client-manager.ts`.
- `mswjs/interceptors` README (`WebSocketInterceptor`).
- mswjs.io/docs: `/sse`, `/api/sse`, `/websocket`, `/api/ws`, `/api/graphql`, `/limitations`.
- `maloguertin/msw-trpc`: README, `packages/msw-trpc/src/links.ts`, issues #47 and #53.
- trpc.io/docs/client/links/httpSubscriptionLink.
- the-guild.dev/graphql/yoga-server/docs/features/subscriptions.
- nodejs.org/api/globals (`EventSource`).
- Hono v5.0.0 release notes.
- mockoon.com/releases/9.0.0.
