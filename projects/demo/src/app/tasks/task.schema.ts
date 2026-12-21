import { type } from 'arktype';

/** A task as `GET /api/tasks/:id` must send it; `tasks.byId` validates its result against it. */
export const TaskSchema = type({
  id: 'string',
  title: 'string',
  status: "'open' | 'done'",
  updatedAt: 'string.date.iso',
  version: 'number.integer',
});
