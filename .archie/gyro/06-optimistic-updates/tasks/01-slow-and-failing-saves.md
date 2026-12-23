# 01 — Slow and failing saves on demand

**Epic:** 6
**Status:** done
**Label:** ready-for-agent
**Blocked by:** None — can start immediately
**Integration:** deferred to #8
**Builds:** the mock task store's two save settings, the `/api/sim/slow-saves` and `/api/sim/fail-next-save` endpoints of `@gyro/mocks`, and the demo toolbar's "Saves" group (User Stories 38, 39)

**Demoable outcome:** A demo visitor can slow down saves or make the next one fail from the toolbar, and sees today's task edit wait or show its error.

- [x] With "Slow saves" on, saving a task title visibly takes longer; turning it off makes saves fast again. The toggle shows whether it is on.
- [x] After pressing "Fail next save", the next save answers 500, the detail page shows its error message, and the task on the server is unchanged.
- [x] Only one save fails per press; the one after it succeeds.
- [x] Neither control affects reads or the realtime simulation buttons.
- [x] Resetting the task store turns both settings off, and both endpoints work in Vitest as well as in the browser.

## Proof

_Built on:_ ee49ab1191244600f09b4a495a406994da3f50b2

- Slow saves waits, off is fast again, the toggle shows its state — test: `projects/demo/src/app/tasks/save-mocks.spec.ts` › `holds a save back while slow saves is on, without holding back reads, and answers at once when off`; `projects/demo/src/app/app.spec.ts` › `turns slow saves on and off, showing the setting the server confirmed`, passing · app: toggled "Slow saves" on `/tasks/2` and saved a title → 1.56 s with it on (pressed, amber), 22 ms with it off
- Fail next save answers 500, the detail page shows its error, the server's task is unchanged — test: `projects/demo/src/app/tasks/save-mocks.spec.ts` › `fails only the next save with a 500 that leaves the task unchanged, and never fails a read`; `projects/demo/src/app/tasks/task-detail/task-detail.spec.ts` › `shows an error when saving an edit fails`, passing · app: pressed "Fail next save", saved "Lost title" → "Could not save changes.", and `GET /api/tasks/2` identical before and after
- Only one save fails per press — test: `projects/demo/src/app/tasks/save-mocks.spec.ts` › `fails only the next save with a 500 that leaves the task unchanged, and never fails a read`, passing · app: the save after the failed one showed "Kept title" and cleared the message
- Neither control affects reads or realtime buttons — test: the two `save-mocks.spec.ts` tests above for reads; `projects/demo/src/app/tasks/realtime-mocks.spec.ts` › `runs realtime simulations at once while saves are slow, without using up the failing save`, passing
- Resetting the store turns both off, and both endpoints work in Vitest and the browser — test: `projects/demo/src/app/tasks/save-mocks.spec.ts` › `turns both settings off on resetTaskStore()`, passing · app: both endpoints answered through the demo's MSW worker
