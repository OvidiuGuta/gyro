# 01 — Paged tasks in the mock API

**Epic:** 7
**Status:** done
**Label:** ready-for-agent
**Blocked by:** None — can start immediately
**Integration:** deferred to #8
**Builds:** the skip/take form of `GET /api/tasks`, `POST /api/sim/add-tasks`, `POST /api/sim/slow-pages` and `POST /api/sim/fail-next-page` in `@gyro/mocks`, the two new store settings, and the "Pages" group in the demo's simulation toolbar (User Stories 58, 59)

**Demoable outcome:** Pressing "Add 100 tasks" in the demo fills the task list and raises the header count, and the mock API serves those tasks a page at a time.

- [x] Pressing "Add 100 tasks" shows the new tasks in the list and the header count with no reload.
- [x] `GET /api/tasks?skip=20&take=20` answers `{ items, total }` with the 21st to 40th newest tasks and the full count, and a `status` narrows both.
- [x] A `skip` past the end answers an empty `items` with the right `total`.
- [x] `GET /api/tasks` without `skip` and `take` answers exactly as before, in the same order.
- [x] With "Slow pages" on, only skip/take reads answer late. The button shows whether it is on.
- [x] After "Fail next page", the next skip/take read answers 500 and the one after it succeeds. Other reads and saves are unaffected.
- [x] Resetting the task store brings back the 3 seed tasks and turns both settings off.
- [x] The existing demo pages, unit tests and e2e tests pass unchanged.

## Proof

_Built on:_ df768754d395480eaf569b0129b2f6d0e2fc203c

- "Add 100 tasks" reaches the list and the header count with no reload — test: `projects/demo/src/app/app.spec.ts` › `adds 100 tasks, which reach the list and the header count with no reload`, passing · app: pressed it on `/` → 3 to 103 rows and "open" 2 to 102, same page load
- `skip=20&take=20` answers the 21st to 40th newest with the full count, and `status` narrows both — test: `projects/demo/src/app/tasks/task-mocks.spec.ts` › `serves the 21st to 40th newest tasks with the full count`, `narrows both the items and the total by status`, passing
- A `skip` past the end answers empty `items` with the right `total` — test: `projects/demo/src/app/tasks/task-mocks.spec.ts` › `serves no items past the end, with the right total`, passing
- Without `skip` and `take` the answer is as before, in the same order — test: `projects/demo/src/app/tasks/task-mocks.spec.ts` › `adds as many tasks as asked, last in the full list and first in the pages`; `projects/demo/src/app/tasks/tasks.api.spec.ts` › `is served in id order, which an edit does not change`, passing
- "Slow pages" delays only skip/take reads and shows its state — test: `projects/demo/src/app/tasks/task-mocks.spec.ts` › `holds only skip/take reads back while slow pages is on, and answers them at once when off`; `projects/demo/src/app/app.spec.ts` › `turns slow pages on and off, showing the setting the server confirmed`, passing · app: with it on (pressed, amber) a page read took 1.5 s and the full list 4 ms; off, 4 ms
- "Fail next page" fails one skip/take read and nothing else — test: `projects/demo/src/app/tasks/task-mocks.spec.ts` › `fails only the next skip/take read with a 500, and no other read or save`, passing · app: full list 200, page read 500, next page read 200
- Resetting the store brings back the 3 seed tasks and turns both settings off — test: `projects/demo/src/app/tasks/task-mocks.spec.ts` › `brings back the seed tasks and turns both settings off on resetTaskStore()`, passing
- Existing pages and tests pass — all 420 library, 140 demo and 14 e2e tests pass. One exception to "unchanged": `e2e/optimistic.spec.ts:134` now matches the "Add" button exactly, because "Add 100 tasks" also contains "Add"; `save-mocks.spec.ts` was renamed `task-mocks.spec.ts`
