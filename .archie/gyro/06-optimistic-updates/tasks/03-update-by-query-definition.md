# 03 — Update every cached entry of a query

**Epic:** 6
**Status:** todo
**Label:** ready-for-agent
**Blocked by:** #2
**Integration:** deferred to #8
**Builds:** the shared cache interface extended by `GyroHandle` and `ChannelEventContext` (`update` by query definition, `getQueryData`, value-only `setQueryData`), the removal of `QueryDataUpdater`, the "Unchanged", "`update` changes data only", "`getQueryData`" and "Errors in an update function" behaviours for confirmed updates, the demo's WebSocket channel on `update`, and the 5.5 kB size limit (User Stories 1, 2, 3, 10, 26, 27, 29, 30, 32, 43, 44)

**Demoable outcome:** One `update(query, fn)`, from a channel or `injectGyro()`, changes every cached entry of that query with no request, and the demo's WebSocket push uses it.

- [ ] `update(query, fn)` runs `fn` with the current data and the args of every cached entry of that query, whatever its data shape, and mounted views change at once with zero requests.
- [ ] The types of `fn`'s data, args and return value are inferred, and a wrong return type does not compile.
- [ ] An entry whose result is the same reference, or an array holding the same items, does not re-render.
- [ ] An update made during a running fetch shows at once and is applied again when the fetch lands, together with the fetch's other changes.
- [ ] An update made during a query's first load is applied when the data lands; `fn` never receives `undefined`.
- [ ] `update` creates no entry, and leaves status, error, staleness, the poll countdown and the idle order as they were.
- [ ] If `fn` throws for any entry, no entry changes and the caller gets the error. If it throws only when it runs again on a landing fetch, the fetch's data shows and the error reaches Angular's `ErrorHandler`.
- [ ] `getQueryData(query, args)` returns the exact entry's typed data, or `undefined` when it is not cached, with no fetch and no new entry. Wrong or missing args do not compile.
- [ ] `update` and `getQueryData` behave the same in a channel's `onEvent`, and `update` does nothing once the channel is disconnected.
- [ ] `setQueryData` accepts only a value; passing an updater function does not compile, and `QueryDataUpdater` is no longer exported.
- [ ] The demo's "WS push" button still updates the header, detail and list with zero extra GETs.
- [ ] `pnpm size` passes with the `ng-gyro` limit at 5.5 kB.
