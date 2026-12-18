/*
 * The demo's task queries. Import as a group, `import * as tasks from './tasks.api'`, and pass a
 * definition to `injectQuery`.
 */
import type { Task } from '@gyro/mocks';
import { defineQuery } from 'ng-gyro';
import { taskTags } from './task-tags';

/** Every task, from `GET /api/tasks`. */
export const list = defineQuery({
  tags: [taskTags.all()],
  handler: async (_args, { signal }) => {
    const response = await fetch('/api/tasks', { signal });
    if (!response.ok) throw new Error(`GET /api/tasks failed with ${response.status}`);
    return (await response.json()) as Task[];
  },
});

/** One task by id, from `GET /api/tasks/:id`. */
export const byId = defineQuery({
  handler: async (id: string, { signal }) => {
    const response = await fetch(`/api/tasks/${encodeURIComponent(id)}`, { signal });
    if (!response.ok) throw new Error(`GET /api/tasks/${id} failed with ${response.status}`);
    return (await response.json()) as Task;
  },
  tags: (id) => [taskTags.byId(id)],
});
