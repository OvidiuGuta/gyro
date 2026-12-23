# 01 — Slow and failing saves on demand

**Epic:** 6
**Status:** todo
**Label:** ready-for-agent
**Blocked by:** None — can start immediately
**Integration:** deferred to #8
**Builds:** the mock task store's two save settings, the `/api/sim/slow-saves` and `/api/sim/fail-next-save` endpoints of `@gyro/mocks`, and the demo toolbar's "Saves" group (User Stories 38, 39)

**Demoable outcome:** A demo visitor can slow down saves or make the next one fail from the toolbar, and sees today's task edit wait or show its error.

- [ ] With "Slow saves" on, saving a task title visibly takes longer; turning it off makes saves fast again. The toggle shows whether it is on.
- [ ] After pressing "Fail next save", the next save answers 500, the detail page shows its error message, and the task on the server is unchanged.
- [ ] Only one save fails per press; the one after it succeeds.
- [ ] Neither control affects reads or the realtime simulation buttons.
- [ ] Resetting the task store turns both settings off, and both endpoints work in Vitest as well as in the browser.
