/*
 * Gyro's private fake API, shared by library tests, the demo and e2e tests.
 * Workspace-only: imported through the `@gyro/mocks` path alias, never by the library's source.
 */
import { delay, http, HttpResponse, type AnyHandler } from 'msw';
import {
  buildRealtimeHandlers,
  type SseTaskChangedEvent,
  type WsTaskPushEvent,
} from './realtime';

export type { SseTaskChangedEvent, WsTaskPushEvent };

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

/** The highest task id given out so far. It never goes down on a delete, so no id is used twice. */
let lastTaskId = tasks.length;

/** How long a save takes while slow saves is on: long enough to see the app wait. */
const SLOW_SAVE_MS = 1500;

/** How the store answers saves, set through `/api/sim/*`. Reads and realtime simulations ignore it. */
interface SaveSettings {
  slow: boolean;
  failNext: boolean;
}

const defaultSaveSettings = (): SaveSettings => ({ slow: false, failNext: false });

let saveSettings = defaultSaveSettings();

/**
 * Puts the store back to the seed tasks and the ids that follow them, and turns its save settings
 * off. The Vitest setup calls it after every test.
 */
export function resetTaskStore(): void {
  taskStore = seededTasks();
  lastTaskId = tasks.length;
  saveSettings = defaultSaveSettings();
}

/** Body of `POST /api/sim/slow-saves`, which answers with the same shape. */
export interface SlowSavesSetting {
  readonly enabled: boolean;
}

/** Fields `POST /api/tasks` takes to create a task, which starts open. */
export type NewTask = Pick<Task, 'title'>;

/** Fields `PATCH /api/tasks/:id` accepts to update an existing task. */
export type TaskPatch = Partial<Pick<Task, 'title' | 'status'>>;

function findTaskById(id: string): Task | undefined {
  return taskStore.find((task) => task.id === id);
}

function createTask({ title }: NewTask): Task {
  const created: Task = {
    id: String(++lastTaskId),
    title,
    status: 'open',
    updatedAt: new Date().toISOString(),
    version: 1,
  };
  taskStore.push(created);
  return created;
}

/** Returns false when the store holds no such task. */
function deleteTask(id: string): boolean {
  const index = taskStore.findIndex((task) => task.id === id);
  if (index === -1) return false;
  taskStore.splice(index, 1);
  return true;
}

function patchTask(id: string, patch: TaskPatch): Task | undefined {
  const index = taskStore.findIndex((task) => task.id === id);
  if (index === -1) return undefined;

  const current = taskStore[index];
  const updated: Task = {
    ...current,
    ...(patch.title !== undefined ? { title: patch.title } : {}),
    ...(patch.status !== undefined ? { status: patch.status } : {}),
    updatedAt: new Date().toISOString(),
    version: current.version + 1,
  };
  taskStore[index] = updated;
  return updated;
}

/**
 * Answers one save under the settings in force when it arrives: late when saves are slow, and with
 * a 500 instead of running `save` when this is the save to fail. Every save handler goes through it.
 */
async function answerSave<TResponse extends Response>(
  save: () => TResponse,
): Promise<TResponse | HttpResponse<null>> {
  const { slow, failNext } = saveSettings;
  saveSettings.failNext = false;
  if (slow) await delay(SLOW_SAVE_MS);
  return failNext ? new HttpResponse(null, { status: 500 }) : save();
}

/** HTTP-only request handlers of the fake API, safe for Node Vitest (`msw/node`). */
export const handlers = [
  // In store order, which is id order: a new task goes last and an edit keeps a task's place.
  // `?status=` filters the list.
  http.get('/api/tasks', ({ request }) => {
    const status = new URL(request.url).searchParams.get('status');
    return HttpResponse.json(
      status === null ? taskStore : taskStore.filter((task) => task.status === status),
    );
  }),
  http.get<{ id: string }>('/api/tasks/:id', ({ params }) => {
    const task = findTaskById(params.id);
    return task ? HttpResponse.json(task) : new HttpResponse(null, { status: 404 });
  }),
  http.patch<{ id: string }, TaskPatch>('/api/tasks/:id', async ({ params, request }) => {
    const patch = await request.json();
    return answerSave(() => {
      const updated = patchTask(params.id, patch);
      return updated ? HttpResponse.json(updated) : new HttpResponse(null, { status: 404 });
    });
  }),
  http.post<never, NewTask>('/api/tasks', async ({ request }) => {
    const newTask = await request.json();
    return answerSave(() => HttpResponse.json(createTask(newTask), { status: 201 }));
  }),
  http.delete<{ id: string }>('/api/tasks/:id', ({ params }) =>
    answerSave(() => new HttpResponse(null, { status: deleteTask(params.id) ? 204 : 404 })),
  ),
  http.post<never, SlowSavesSetting>('/api/sim/slow-saves', async ({ request }) => {
    const { enabled } = await request.json();
    saveSettings.slow = enabled;
    return HttpResponse.json({ enabled });
  }),
  http.post('/api/sim/fail-next-save', () => {
    saveSettings.failNext = true;
    return new HttpResponse(null, { status: 204 });
  }),
];

/** Builds browser-only realtime MSW handlers against the shared in-memory `taskStore`. */
export function createRealtimeHandlers(): readonly AnyHandler[] {
  return buildRealtimeHandlers({ findById: findTaskById, patch: patchTask });
}

/**
 * Browser-only MSW handlers serving SSE (`GET /api/events`), WebSocket (`/ws/updates`), and the
 * realtime simulation endpoints against the shared `taskStore`. Empty in Node where `EventSource`
 * does not exist (ADR-0002).
 */
export const realtimeHandlers: readonly AnyHandler[] =
  typeof EventSource === 'undefined' ? [] : createRealtimeHandlers();
