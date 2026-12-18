# 06 — Build the interactive browser playground

**Epic:** 1
**Status:** done
**Label:** ready-for-agent
**Blocked by:** #3, #4, #5
**Integration:** deferred to #7
**Builds:** Thin framework-free interactive browser playground served by Vite and wired to the spike client and MSW browser worker (`setupWorker` with real browser `fetch`, `EventSource` and `WebSocket`).

**Demoable outcome:** Opening the Vite playground in a browser lets the author trigger mutations, polling, SSE invalidation bursts, WebSocket direct cache writes, optimistic failures and multi-page pagination while watching active queries, cache entries, tag mappings and the live event-to-fetch timeline update in real time.

- [x] Opening the playground starts the MSW browser worker with real browser `EventSource` and `WebSocket` connections and renders live task list, filtered list, detail, summary count and paginated feed panels driven by the spike client.
- [x] Controls let the user trigger every baseline and stress action interactively: create/edit/delete tasks, toggle polling, emit single SSE invalidations and 10-event SSE bursts, push WebSocket task updates, trigger a failing optimistic mutation with an overlapping SSE event, load additional pages and reset the mock store.
- [x] An inspector view displays active query subscriptions, cached entries, tag-to-query mappings and the live event-to-fetch timeline alongside network request counts.
- [x] Authoring ergonomics of the task-tracker Gyro API remain cleanly separated from the playground UI so definitions can be read and evaluated directly.

## Proof

_Built on:_ 82750e96a15c1749b2a7dac44b300590a5563c3a

- Opening the playground starts the MSW browser worker with real browser `EventSource` and `WebSocket` connections and renders live task list, filtered list, detail, summary count and paginated feed panels driven by the spike client — test: `src/playground/controller.spec.ts` › `hydrates all task panels, connects SSE and WebSocket, and exposes inspector state with request counts` and `src/playground/render.spec.ts` › `renders all 5 live panels and the inspector view (entries, tag mappings, timeline, request counts)`, passing
- Controls let the user trigger every baseline and stress action interactively — test: `src/playground/controller.spec.ts` › `supports create, edit, delete, selectTask, and loadNextPage actions`, `toggles polling on and off cleanly`, `handles single SSE invalidation, 10-event SSE burst coalescing, and WebSocket direct cache writes`, `runs a failing optimistic mutation overlapping an SSE invalidation and settles on latest server truth, and resets the store`, and `src/playground/render.spec.ts` › `wires every interactive control button and form to the controller`, passing
- An inspector view displays active query subscriptions, cached entries, tag-to-query mappings and the live event-to-fetch timeline alongside network request counts — test: `src/engine/client.spec.ts` › `exposes a read-only inspect() snapshot of active subscriptions, cached entries, and tag-to-query mappings`, `src/playground/controller.spec.ts` › `hydrates all task panels, connects SSE and WebSocket, and exposes inspector state with request counts`, and `src/playground/render.spec.ts` › `renders all 5 live panels and the inspector view (entries, tag mappings, timeline, request counts)`, passing
- Authoring ergonomics of the task-tracker Gyro API remain cleanly separated from the playground UI — diff: `src/domain/api.ts` (unmodified) vs `src/playground/controller.ts:1` and `src/playground/render.ts:1` (playground only consumes `api` and `taskTags` without mixing UI concerns into domain definitions) · not driven: structural separation and no Run the app fact in AGENTS.md yet
