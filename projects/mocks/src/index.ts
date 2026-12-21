/*
 * Gyro's private fake API, shared by library tests, the demo and e2e tests.
 * Workspace-only: imported through the `@gyro/mocks` path alias, never by the library's source.
 */
import { http, HttpResponse } from 'msw';

/** A task on the spike's domain model. */
export interface Task {
  id: string;
  title: string;
  status: 'open' | 'done';
  updatedAt: string;
  version: number;
}

/** The seed tasks the in-memory store starts from, and returns to on `resetTaskStore()`. */
export const tasks: readonly Task[] = [
  {
    id: '1',
    title: 'Write the sync ADR',
    status: 'done',
    updatedAt: '2026-12-01T09:00:00.000Z',
    version: 2,
  },
  {
    id: '2',
    title: 'Set up the workspace',
    status: 'open',
    updatedAt: '2026-12-10T14:30:00.000Z',
    version: 1,
  },
  {
    id: '3',
    title: 'Build the core engine',
    status: 'open',
    updatedAt: '2026-12-15T08:15:00.000Z',
    version: 1,
  },
];

const seededTasks = (): Task[] => tasks.map((task) => ({ ...task }));

/** The fake API's in-memory task store; it lives as long as the page or the test file. */
let taskStore = seededTasks();

/** Puts the store back to the seed tasks. The Vitest setup calls it after every test. */
export function resetTaskStore(): void {
  taskStore = seededTasks();
}

/** Fields `PATCH /api/tasks/:id` accepts to update an existing task. */
export type TaskPatch = Partial<Pick<Task, 'title' | 'status'>>;

/** Every request handler of the fake API. */
export const handlers = [
  http.get('/api/tasks', () => HttpResponse.json(taskStore)),
  http.get<{ id: string }>('/api/tasks/:id', ({ params }) => {
    const task = taskStore.find(({ id }) => id === params.id);
    return task ? HttpResponse.json(task) : new HttpResponse(null, { status: 404 });
  }),
  http.patch<{ id: string }, TaskPatch>('/api/tasks/:id', async ({ params, request }) => {
    const index = taskStore.findIndex(({ id }) => id === params.id);
    if (index === -1) return new HttpResponse(null, { status: 404 });

    const patch = await request.json();
    const current = taskStore[index];
    const updated: Task = {
      ...current,
      ...(patch.title !== undefined ? { title: patch.title } : {}),
      ...(patch.status !== undefined ? { status: patch.status } : {}),
      updatedAt: new Date().toISOString(),
      version: current.version + 1,
    };
    taskStore[index] = updated;
    return HttpResponse.json(updated);
  }),
];
