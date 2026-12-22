# 02 — Core Change Channels, lifecycle, coalescing, and reconnect catch-up

**Epic:** 5.2
**Status:** todo
**Label:** ready-for-agent
**Blocked by:** #1
**Integration:** deferred to #5
**Builds:** `defineChannel`, `ChannelDefinition`, `ChannelControls`, `ChannelEventContext`, `ɵGYRO_CHANNEL_INTERCEPTOR` / `ɵGyroChannelInterceptor`, `GyroConfig.channels` on `provideGyro`, and `QueryEngine` Change Channel runtime (subscriber-gated lazy connect on 0→1 active query subscribers, route-transition persistence, teardown and pending-burst cancellation on `reset()` and root destroy, automatic reconnect on next subscriber after `reset()`, SSR no-op, fixed-window `coalesceMs` invalidation coalescing feeding Trailing Refetch, immediate `ctx.setQueryData`, and `reconnect()` catch-up for `reconnectTags` or all cached entries)

**Demoable outcome:** Applications can define transport-agnostic Change Channels with `defineChannel` (direct config or Setup Factory), register zero, one, or multiple channels via `provideGyro({ channels })`, and have them connect lazily on the first active query subscriber, coalesce rapid tag invalidations over a fixed window into Trailing Refetch, apply `ctx.setQueryData` immediately, catch up cleanly on `reconnect()`, disconnect cleanly on `reset()` or root destroy, and remain a no-op in SSR.

- [ ] `defineChannel` accepts either a direct config or a Setup Factory (invoked once per root injector on first channel activation with Angular DI access via `inject()`), separating `connect({ emit, reconnect }) => cleanup` from `onEvent(event, ctx)` with inferred event types.
- [ ] `provideGyro({ channels })` accepts zero, one, or multiple `ChannelDefinition` instances; each registered channel connects at most once per root injector when total active query subscribers rise from `0` to `1` and stays connected across route/component swaps (even if subscribers briefly drop to `0`).
- [ ] Calling `injectGyro().reset()` or destroying the root injector disconnects every active channel (invoking its cleanup callback) and cancels any pending coalescing timers so pre-reset bursts never fire post-reset fetches; mounting a new query subscriber after `reset()` reconnects registered channels automatically.
- [ ] On the server platform (SSR), registered channels never invoke `connect`, never schedule coalescing timers, and never issue background work.
- [ ] Channel `ctx.invalidate(...tags)` coalesces bursts using a per-channel fixed batch window (`coalesceMs`, defaulting to `50` ms; `<= 0` or non-finite values flush synchronously), collapsing duplicate tags across rapid events into one coordinated invalidation flush with bounded latency under continuous streams and flowing into Trailing Refetch whenever a matching entry is already fetching.
- [ ] Channel `ctx.setQueryData(...)` applies synchronously and immediately (bypassing `coalesceMs`), sharing the exact typed overload semantics of `injectGyro().setQueryData`.
- [ ] Calling `reconnect()` invalidates the channel's configured `reconnectTags` — or all cached entries when `reconnectTags` is omitted (refetching active subscribers and marking unsubscribed warm entries `stale` with zero background fetches) — through the channel's coalesced Trailing Refetch path.
- [ ] When an internal `ɵGYRO_CHANNEL_INTERCEPTOR` is provided in the root injector, `QueryEngine` registers configured channels with it and delegates channel `connect` / cleanup to the interceptor instead of invoking the channel's real `connect`.
- [ ] Core `ng-gyro` stays RxJS-free, zoneless, and within its `5 kB` gzip size budget.
