# 07 — Optimistic create and delete

**Epic:** 6
**Status:** done
**Label:** ready-for-agent
**Blocked by:** #6
**Integration:** deferred to #8
**Builds:** `POST /api/tasks` and `DELETE /api/tasks/:id` in `@gyro/mocks`, the demo's create and delete mutations with an `optimistic` hook, the new-task form, the per-row delete button, the failed-save message on the list page, and the unlinked row for a temporary id (User Stories 35, 36)

**Demoable outcome:** In the demo, a new task appears and a deleted task disappears at once, and both undo themselves with an error message when the save fails.

- [x] With "Slow saves" on, submitting the new-task form shows the task at once in All and Open and raises the open count. An empty title cannot be submitted.
- [x] A task still being created has no link. Once the server answers, it is replaced by the server's task, with a working link and no duplicate left behind.
- [x] With "Slow saves" on, deleting a task removes it at once from every tab and lowers its count.
- [x] After "Fail next save", a created task disappears again and a deleted task comes back in its place, each with an error message on the list page.
- [x] The "Slow saves" and "Fail next save" controls apply to create and delete as they do to edits, and a failed one leaves the server's tasks unchanged.

## Proof

_Built on:_ e07b7e1ddd4ec1f803564c48c5c0f7473158bb7f

Specs are in `projects/demo/src/app/tasks/`. The app walk ran with "Slow saves" on and recorded every animation frame.

- Submitting shows the task at once in All and Open and raises the open count; an empty title cannot be submitted — test: `tasks.api.spec.ts` › `adds a new task last to the full and the open list while it is saved, and drops it when it fails`; `task-list/new-task-form/new-task-form.spec.ts` › `cannot submit the empty title`, passing · diff: the count comes from the unfiltered list, `projects/demo/src/app/app.ts` `statusCounts` · app: added "Fresh task" on Open → listed in the next frame, header 2 → 3 open; Add disabled while empty
- A task being created has no link, then becomes the server's task with a working link and no duplicate — test: `task-list/task-list.spec.ts` › `shows a new task at once without a link, then the saved one with its link before any refetch lands`, `shows two overlapping creates once each, whatever a refetch running between them brings`, passing · app: frames went no link → linked with one row throughout, and the link opened `/tasks/4`
- Deleting removes the task at once from every tab and lowers its count — test: `tasks.api.spec.ts` › `takes a deleted task out of every list while it is saved, and puts it back in its place when it fails`, passing · app: deleted "Set up the workspace" on All → gone in the next frame, header 3 → 2 open, gone from Open before the save finished
- After a failed save a created task goes and a deleted one comes back in place, each with a message — test: `task-list/task-list.spec.ts` › `drops a new task whose save fails, says so, and gives its title back to an empty field`, `removes a deleted task at once, and puts it back in its place with a message when the save fails`, passing · app: "Could not add "Doomed task"." and "Could not delete "Write the sync ADR".", the row back in first place
- The Saves controls apply to create and delete, and a failed one changes nothing on the server — test: `save-mocks.spec.ts` › `holds a create/delete back while slow saves is on, storing it only once it answers`, `fails a create/delete once with a 500 that leaves the tasks unchanged`, passing · app: `GET /api/tasks` after both failures held the same three tasks
