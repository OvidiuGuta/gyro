# 03 — Update every cached entry of a query

**Epic:** 6
**Status:** done
**Label:** ready-for-agent
**Blocked by:** #2
**Integration:** deferred to #8
**Builds:** the shared cache interface extended by `GyroHandle` and `ChannelEventContext` (`update` by query definition, `getQueryData`, value-only `setQueryData`), the removal of `QueryDataUpdater`, the "Unchanged", "`update` changes data only", "`getQueryData`" and "Errors in an update function" behaviours for confirmed updates, the demo's WebSocket channel on `update`, and the 5.5 kB size limit (User Stories 1, 2, 3, 10, 26, 27, 29, 30, 32, 43, 44)

**Demoable outcome:** One `update(query, fn)`, from a channel or `injectGyro()`, changes every cached entry of that query with no request, and the demo's WebSocket push uses it.

- [x] `update(query, fn)` runs `fn` with the current data and the args of every cached entry of that query, whatever its data shape, and mounted views change at once with zero requests.
- [x] The types of `fn`'s data, args and return value are inferred, and a wrong return type does not compile.
- [x] An entry whose result is the same reference, or an array holding the same items, does not re-render.
- [x] An update made during a running fetch shows at once and is applied again when the fetch lands, together with the fetch's other changes.
- [x] An update made during a query's first load is applied when the data lands; `fn` never receives `undefined`.
- [x] `update` creates no entry, and leaves status, error, staleness, the poll countdown and the idle order as they were.
- [x] If `fn` throws for any entry, no entry changes and the caller gets the error. If it throws only when it runs again on a landing fetch, the fetch's data shows and the error reaches Angular's `ErrorHandler`.
- [x] `getQueryData(query, args)` returns the exact entry's typed data, or `undefined` when it is not cached, with no fetch and no new entry. Wrong or missing args do not compile.
- [x] `update` and `getQueryData` behave the same in a channel's `onEvent`, and `update` does nothing once the channel is disconnected.
- [x] `setQueryData` accepts only a value; passing an updater function does not compile, and `QueryDataUpdater` is no longer exported.
- [x] The demo's "WS push" button still updates the header, detail and list with zero extra GETs.
- [x] `pnpm size` passes with the `ng-gyro` limit at 5.5 kB.

## Proof

_Built on:_ bf1fbda634dbb3b389ab8695edb3988950999aaf

`IG` is `projects/ng-gyro/src/lib/inject-gyro.spec.ts`; `CE` is `projects/ng-gyro/src/lib/cache-entry.spec.ts` › `CacheEntry`; `CH` is `projects/ng-gyro/src/lib/channel.spec.ts` › `Change Channel direct cache operations`.

- `fn` runs on every cached entry with its data and args, any shape, zero requests — test: IG › `injectGyro().update > changes every cached entry of the query at once, by its args and with no request, and no other query`, passing
- Types are inferred, a wrong return type does not compile — test: IG › `injectGyro().update > infers the data, args and return type of the update function from the query's definition`, passing (rejections held by the typecheck gate)
- An unchanged result does not re-render — test: IG › `injectGyro().update > re-renders only the views whose data changed`; CE › `keeps the old reference when an update returns an array of the same items, and takes any other result`, passing
- An update during a running fetch shows at once and is applied again on landing — test: IG › `injectGyro().update > shows an update made during a running fetch at once, and applies it again with the fetch's other changes`, passing
- An update during a first load is applied on landing, never on `undefined` — test: IG › `injectGyro().update > applies an update made during a query's first load when its data lands, with the entry's args and never undefined data`, passing
- Creates no entry; leaves status, error, staleness, poll countdown and idle order — test: IG › `injectGyro().update > creates no entry, runs no Setup Factory, and leaves the idle order as it was`, `leaves status, error and staleness as they were`, `leaves the poll countdown as it was`, passing
- A throw changes nothing and reaches the caller; a throw only on landing goes to `ErrorHandler` — test: IG › `injectGyro().update > changes no entry and throws to the caller when the function throws for any of them`, `shows the fetch's data and reports to ErrorHandler when the function throws only on a landing fetch`, passing
- `getQueryData` returns the exact entry's typed data or `undefined`, with no fetch or entry — test: IG › `injectGyro().getQueryData > infers the data type and rejects wrong or missing args`, `returns the data of the exact entry, matching object args by value`, `returns undefined for a query that is not cached, with no Setup Factory run, fetch, entry or change to the idle order`, passing
- Same behaviour in `onEvent`, nothing after disconnect — test: CH › `updates every cached entry with ctx.update at once (bypassing coalesceMs), reading server data with ctx.getQueryData`, `ignores ctx.update once the channel is disconnected`, passing
- `setQueryData` accepts only a value; `QueryDataUpdater` is gone — test: IG › `injectGyro().setQueryData > infers args and data types for zero-arg, parameterized, and schema-validated queries`, passing · diff: no `QueryDataUpdater` left in `projects/`, `e2e/` or `docs/` (searched)
- "WS push" updates header, detail and list with zero extra GETs — test: `e2e/realtime.spec.ts` › `WebSocket push updates header counts, detail, and list views with zero extra GET requests`, passing in Chromium
- `pnpm size` passes at 5.5 kB — gate: `ng-gyro` 5.04 kB of 5.5 kB, `.size-limit.json:8`
