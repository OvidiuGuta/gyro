import { setupWorker } from 'msw/browser';
import { createTaskHandlers, type TaskHandlerOptions } from './handlers';
import { createTaskStore, type TaskStore } from './task-store';

export function createMockWorker(store: TaskStore = createTaskStore(), options?: TaskHandlerOptions) {
  const handlers = createTaskHandlers(store, options);
  const worker = setupWorker(...handlers);
  return { worker, store };
}
