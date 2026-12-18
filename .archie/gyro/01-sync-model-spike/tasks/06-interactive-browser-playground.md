# 06 — Build the interactive browser playground

**Epic:** 1
**Status:** todo
**Label:** ready-for-agent
**Blocked by:** #3, #4, #5
**Integration:** deferred to #7
**Builds:** Thin framework-free interactive browser playground served by Vite and wired to the spike client and MSW browser worker (`setupWorker` with real browser `fetch`, `EventSource` and `WebSocket`).

**Demoable outcome:** Opening the Vite playground in a browser lets the author trigger mutations, polling, SSE invalidation bursts, WebSocket direct cache writes, optimistic failures and multi-page pagination while watching active queries, cache entries, tag mappings and the live event-to-fetch timeline update in real time.

- [ ] Opening the playground starts the MSW browser worker with real browser `EventSource` and `WebSocket` connections and renders live task list, filtered list, detail, summary count and paginated feed panels driven by the spike client.
- [ ] Controls let the user trigger every baseline and stress action interactively: create/edit/delete tasks, toggle polling, emit single SSE invalidations and 10-event SSE bursts, push WebSocket task updates, trigger a failing optimistic mutation with an overlapping SSE event, load additional pages and reset the mock store.
- [ ] An inspector view displays active query subscriptions, cached entries, tag-to-query mappings and the live event-to-fetch timeline alongside network request counts.
- [ ] Authoring ergonomics of the task-tracker Gyro API remain cleanly separated from the playground UI so definitions can be read and evaluated directly.
