# 07 — Optimistic create and delete

**Epic:** 6
**Status:** todo
**Label:** ready-for-agent
**Blocked by:** #6
**Integration:** deferred to #8
**Builds:** `POST /api/tasks` and `DELETE /api/tasks/:id` in `@gyro/mocks`, the demo's create and delete mutations with an `optimistic` hook, the new-task form, the per-row delete button, the failed-save message on the list page, and the unlinked row for a temporary id (User Stories 35, 36)

**Demoable outcome:** In the demo, a new task appears and a deleted task disappears at once, and both undo themselves with an error message when the save fails.

- [ ] With "Slow saves" on, submitting the new-task form shows the task at once in All and Open and raises the open count. An empty title cannot be submitted.
- [ ] A task still being created has no link. Once the server answers, it is replaced by the server's task, with a working link and no duplicate left behind.
- [ ] With "Slow saves" on, deleting a task removes it at once from every tab and lowers its count.
- [ ] After "Fail next save", a created task disappears again and a deleted task comes back in its place, each with an error message on the list page.
- [ ] The "Slow saves" and "Fail next save" controls apply to create and delete as they do to edits, and a failed one leaves the server's tasks unchanged.
