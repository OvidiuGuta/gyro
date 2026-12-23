import type { Task } from '@gyro/mocks';
import { defineTag } from 'ng-gyro';

/** The demo's tags on the task domain, each declaring the data its queries cache. */
export const taskTags = {
  all: defineTag<Task[]>('tasks'),
  byId: defineTag<Task, [id: string]>((id) => `task:${id}`),
};
