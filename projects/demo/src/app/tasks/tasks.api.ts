/*
 * The demo's task queries and mutations. Import as a group, `import * as tasks from './tasks.api'`,
 * and pass a definition to `injectQuery` or `injectMutation`.
 */
import { inject } from '@angular/core';
import type { Task, TaskPatch } from '@gyro/mocks';
import { defineMutation, defineQuery } from 'ng-gyro';
import { ApiClient } from '../api-client';
import { taskTags } from './task-tags';
import { TaskSchema } from './task.schema';

/** Arguments to `tasks.update`: the target task id plus the fields to patch. */
export type UpdateTaskArgs = { readonly id: string } & TaskPatch;

/** Every task, from `GET /api/tasks`. */
export const list = defineQuery(() => {
  const api = inject(ApiClient);
  return {
    tags: [taskTags.all()],
    handler: (_args, { signal }) => api.get<Task[]>('/tasks', signal),
  };
});

/** One task by id, from `GET /api/tasks/:id`, validated against `TaskSchema`. */
export const byId = defineQuery(() => {
  const api = inject(ApiClient);
  return {
    handler: (id: string, { signal }) => api.get(`/tasks/${encodeURIComponent(id)}`, signal),
    tags: (id) => [taskTags.byId(id)],
    schema: TaskSchema,
  };
});

/** Updates a task's title and/or status via `PATCH /api/tasks/:id`, invalidating list and detail. */
export const update = defineMutation(() => {
  const api = inject(ApiClient);
  return {
    handler: ({ id, ...patch }: UpdateTaskArgs, { signal }) =>
      api.patch(`/tasks/${encodeURIComponent(id)}`, patch, signal),
    invalidates: ({ id }) => [taskTags.all(), taskTags.byId(id)],
    schema: TaskSchema,
  };
});
