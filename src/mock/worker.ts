import { setupWorker } from 'msw/browser';
import { createTaskHandlers, type TaskHandlerOptions } from './handlers';
import { createRealtimeMockHub, type RealtimeMockHub } from './realtime';
import { createTaskStore, type TaskStore } from './task-store';

export function createMockWorker(
  store: TaskStore = createTaskStore(),
  options?: TaskHandlerOptions,
  realtime: RealtimeMockHub = createRealtimeMockHub(),
) {
  const handlers = [...createTaskHandlers(store, options), ...realtime.handlers];
  const worker = setupWorker(...handlers);
  return { worker, store, realtime };
}
