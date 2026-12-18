/*
 * The demo's task queries. Import as a group, `import * as tasks from './tasks.api'`, and pass a
 * definition to `injectQuery`.
 */
import { inject } from '@angular/core';
import type { Task } from '@gyro/mocks';
import { defineQuery } from 'ng-gyro';
import { ApiClient } from '../api-client';
import { taskTags } from './task-tags';

/** Every task, from `GET /api/tasks`. */
export const list = defineQuery(() => {
  const api = inject(ApiClient);
  return {
    tags: [taskTags.all()],
    handler: (_args, { signal }) => api.get<Task[]>('/tasks', signal),
  };
});

/** One task by id, from `GET /api/tasks/:id`. */
export const byId = defineQuery(() => {
  const api = inject(ApiClient);
  return {
    handler: (id: string, { signal }) => api.get<Task>(`/tasks/${encodeURIComponent(id)}`, signal),
    tags: (id) => [taskTags.byId(id)],
  };
});
