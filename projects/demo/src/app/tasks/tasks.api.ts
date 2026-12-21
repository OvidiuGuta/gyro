/*
 * The demo's task queries and mutations. Import as a group, `import * as tasks from './tasks.api'`,
 * and pass a definition to `injectQuery` or `injectMutation`.
 */
import { HttpClient } from '@angular/common/http';
import { inject } from '@angular/core';
import type { Task, TaskPatch } from '@gyro/mocks';
import { defineMutation, defineQuery } from 'ng-gyro';
import { taskTags } from './task-tags';
import { TaskSchema } from './task.schema';

/** Arguments to `tasks.update`: the target task id plus the fields to patch. */
export type UpdateTaskArgs = { readonly id: string } & TaskPatch;

/** Every task, from `GET /api/tasks`. */
export const list = defineQuery(() => {
  const http = inject(HttpClient);
  return {
    tags: [taskTags.all()],
    handler: () => http.get<Task[]>('/api/tasks'),
  };
});

/** One task by id, from `GET /api/tasks/:id`, validated against `TaskSchema`. */
export const byId = defineQuery(() => {
  const http = inject(HttpClient);
  return {
    handler: (id: string) => http.get(`/api/tasks/${encodeURIComponent(id)}`),
    tags: (id) => [taskTags.byId(id)],
    schema: TaskSchema,
  };
});

/** Updates a task's title and/or status via `PATCH /api/tasks/:id`, invalidating list and detail. */
export const update = defineMutation(() => {
  const http = inject(HttpClient);
  return {
    handler: ({ id, ...patch }: UpdateTaskArgs) =>
      http.patch(`/api/tasks/${encodeURIComponent(id)}`, patch),
    invalidates: ({ id }) => [taskTags.all(), taskTags.byId(id)],
    schema: TaskSchema,
  };
});
