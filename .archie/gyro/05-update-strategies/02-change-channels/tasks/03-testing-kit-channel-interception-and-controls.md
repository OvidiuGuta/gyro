# 03 — Testing kit channel interception and controls

**Epic:** 5.2
**Status:** todo
**Label:** ready-for-agent
**Blocked by:** #2
**Integration:** deferred to #5
**Builds:** `provideGyroTesting` binding `ɵGYRO_CHANNEL_INTERCEPTOR`, `TestChannel<TEvent>` export, and `GyroTestingController.channel(def)` strict channel controls in `ng-gyro/testing`

**Demoable outcome:** Under `provideGyroTesting`, every registered Change Channel's `connect` is automatically intercepted so zero real sockets open while `onEvent` remains live, and `GyroTestingController.channel(def)` lets tests inspect live `connected` state and emit typed fake events or fake reconnects with strict registration and connection checks.

- [ ] Providing `provideGyroTesting` alongside `provideGyro({ channels })` automatically intercepts every registered channel's `connect` (never calling the real transport `connect`) while preserving each channel's Setup Factory and real `onEvent` execution.
- [ ] `GyroTestingController.channel(def)` returns a typed `TestChannel<TEvent>` exposing `emit(event)`, `reconnect()`, and `readonly connected`, reflecting live subscriber-gated connection state (`false` before first subscriber, `true` once subscribed, `false` after `injectGyro().reset()`, and `true` again after remount).
- [ ] Calling `GyroTestingController.channel(def)` for an unregistered channel throws a clear error immediately.
- [ ] Calling `emit(event)` or `reconnect()` on a `TestChannel` while `connected` is `false` (before any query subscribes or after `reset()`) throws a clear error rather than silently dropping the call.
- [ ] Emitting typed fake events and triggering fake reconnects through `TestChannel` drives real coalescing, Trailing Refetch, reconnect catch-up, and `setQueryData` through `QueryEngine` and `GyroTestingController`'s handler queue deterministically under Vitest fake timers.
- [ ] `ng-gyro/testing` stays RxJS-free, zoneless, and within its `10 kB` gzip size budget (and core `ng-gyro` stays within its `5 kB` gzip size budget).
