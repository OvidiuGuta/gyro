# 03 — Testing kit channel interception and controls

**Epic:** 5.2
**Status:** done
**Label:** ready-for-agent
**Blocked by:** #2
**Integration:** deferred to #5
**Builds:** `provideGyroTesting` binding `ɵGYRO_CHANNEL_INTERCEPTOR`, `TestChannel<TEvent>` export, and `GyroTestingController.channel(def)` strict channel controls in `ng-gyro/testing`

**Demoable outcome:** Under `provideGyroTesting`, every registered Change Channel's `connect` is automatically intercepted so zero real sockets open while `onEvent` remains live, and `GyroTestingController.channel(def)` lets tests inspect live `connected` state and emit typed fake events or fake reconnects with strict registration and connection checks.

- [x] Providing `provideGyroTesting` alongside `provideGyro({ channels })` automatically intercepts every registered channel's `connect` (never calling the real transport `connect`) while preserving each channel's Setup Factory and real `onEvent` execution.
- [x] `GyroTestingController.channel(def)` returns a typed `TestChannel<TEvent>` exposing `emit(event)`, `reconnect()`, and `readonly connected`, reflecting live subscriber-gated connection state (`false` before first subscriber, `true` once subscribed, `false` after `injectGyro().reset()`, and `true` again after remount).
- [x] Calling `GyroTestingController.channel(def)` for an unregistered channel throws a clear error immediately.
- [x] Calling `emit(event)` or `reconnect()` on a `TestChannel` while `connected` is `false` (before any query subscribes or after `reset()`) throws a clear error rather than silently dropping the call.
- [x] Emitting typed fake events and triggering fake reconnects through `TestChannel` drives real coalescing, Trailing Refetch, reconnect catch-up, and `setQueryData` through `QueryEngine` and `GyroTestingController`'s handler queue deterministically under Vitest fake timers.
- [x] `ng-gyro/testing` stays RxJS-free, zoneless, and within its `10 kB` gzip size budget (and core `ng-gyro` stays within its `5 kB` gzip size budget).

## Proof

_Built on:_ 4e9ce38b813bb916bd7929227c8c16f91063ac24

- `provideGyroTesting` automatically intercepts every registered channel's `connect` while preserving Setup Factory DI and real `onEvent` execution — test: `projects/ng-gyro/testing/src/lib/test-channel.spec.ts` › `Change Channel interception & GyroTestingController.channel() > automatically intercepts every registered channel connect while preserving Setup Factory DI and real onEvent execution`, `intercepts channels regardless of whether provideGyroTesting precedes or follows provideGyro`, passing
- `GyroTestingController.channel(def)` returns typed `TestChannel<TEvent>` with `emit`, `reconnect`, and live `readonly connected` (`false` → `true` → `false` on `reset()` → `true` on remount) — test: `projects/ng-gyro/testing/src/lib/test-channel.spec.ts` › `Change Channel interception & GyroTestingController.channel() > automatically intercepts every registered channel connect while preserving Setup Factory DI and real onEvent execution`, `reflects live subscriber-gated connected state across mount, unmount, reset, remount, and root destroy`, `per-TestBed isolation > connects the shared channel in the first TestBed`, `starts the next TestBed with the shared channel disconnected until subscribed`, passing
- Requesting an unregistered channel via `GyroTestingController.channel(def)` throws immediately — test: `projects/ng-gyro/testing/src/lib/test-channel.spec.ts` › `Change Channel interception & GyroTestingController.channel() > throws a clear error immediately when requesting an unregistered channel`, passing
- Calling `emit(event)` or `reconnect()` while `connected` is `false` throws a clear error — test: `projects/ng-gyro/testing/src/lib/test-channel.spec.ts` › `Change Channel interception & GyroTestingController.channel() > throws a clear error when calling emit() or reconnect() while disconnected (before subscribe, after reset, or on SSR)`, passing
- Emitting typed fake events and triggering fake reconnects drives real coalescing, Trailing Refetch, reconnect catch-up, and `setQueryData` deterministically under fake timers — test: `projects/ng-gyro/testing/src/lib/test-channel.spec.ts` › `Change Channel interception & GyroTestingController.channel() > drives real coalescing, Trailing Refetch, reconnect catch-up, and setQueryData deterministically under fake timers`, `works alongside declarative stub() handlers in provideGyroTesting()`, passing
- `ng-gyro/testing` stays RxJS-free, zoneless, and within `10 kB` gzip (`ng-gyro` within `5 kB` gzip) — gates: `pnpm lint` (no RxJS imports) and `pnpm size` (`ng-gyro`: 4.81 kB / 5 kB gzip, `ng-gyro/testing`: 4.59 kB / 10 kB gzip), passing
