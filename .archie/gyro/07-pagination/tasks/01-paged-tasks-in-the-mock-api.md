# 01 — Paged tasks in the mock API

**Epic:** 7
**Status:** todo
**Label:** ready-for-agent
**Blocked by:** None — can start immediately
**Integration:** deferred to #8
**Builds:** the skip/take form of `GET /api/tasks`, `POST /api/sim/add-tasks`, `POST /api/sim/slow-pages` and `POST /api/sim/fail-next-page` in `@gyro/mocks`, the two new store settings, and the "Pages" group in the demo's simulation toolbar (User Stories 58, 59)

**Demoable outcome:** Pressing "Add 100 tasks" in the demo fills the task list and raises the header count, and the mock API serves those tasks a page at a time.

- [ ] Pressing "Add 100 tasks" shows the new tasks in the list and the header count with no reload.
- [ ] `GET /api/tasks?skip=20&take=20` answers `{ items, total }` with the 21st to 40th newest tasks and the full count, and a `status` narrows both.
- [ ] A `skip` past the end answers an empty `items` with the right `total`.
- [ ] `GET /api/tasks` without `skip` and `take` answers exactly as before, in the same order.
- [ ] With "Slow pages" on, only skip/take reads answer late. The button shows whether it is on.
- [ ] After "Fail next page", the next skip/take read answers 500 and the one after it succeeds. Other reads and saves are unaffected.
- [ ] Resetting the task store brings back the 3 seed tasks and turns both settings off.
- [ ] The existing demo pages, unit tests and e2e tests pass unchanged.
