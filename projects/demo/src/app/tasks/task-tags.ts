import { defineTag } from 'ng-gyro';

/** The demo's invalidation scopes on the task domain. */
export const taskTags = {
  all: defineTag('tasks'),
  byId: defineTag((id: string) => `task:${id}`),
};
