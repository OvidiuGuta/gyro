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

/** How long a save or a page takes while its slow setting is on: long enough to see the app wait. */
const SLOW_ANSWER_MS = 1500;

/** What the store can be told to answer late or fail: saves, and skip/take reads of the list. */
type RequestKind = 'save' | 'page';

/** How the store answers one kind of request, set through `/api/sim/*`. */
interface AnswerSettings {
  slow: boolean;
  failNext: boolean;
}

const defaultAnswerSettings = (): Record<RequestKind, AnswerSettings> => ({
  save: { slow: false, failNext: false },
  page: { slow: false, failNext: false },
});

/** Other reads and realtime simulations ignore these. */
let answerSettings = defaultAnswerSettings();

/**
 * Puts the store back to the seed tasks and the ids that follow them, and turns its save and page
 * settings off. The Vitest setup calls it after every test.
 */
export function resetTaskStore(): void {
  taskStore = seededTasks();
  lastTaskId = tasks.length;
  answerSettings = defaultAnswerSettings();
}

/** Body of `POST /api/sim/slow-saves` and `/api/sim/slow-pages`, which answer with the same shape. */
export interface SlowSetting {
  readonly enabled: boolean;
}

/** Body of `POST /api/sim/add-tasks`: how many tasks to create. */
export interface AddTasksRequest {
  readonly count: number;
}

/** One page of tasks from `GET /api/tasks?skip=&take=`; `total` counts the tasks of every page. */
export interface TaskPage {
  readonly items: Task[];
  readonly total: number;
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

/** The tasks with the given status, or every task without one, in store order: oldest first. */
function tasksWithStatus(status: string | null): readonly Task[] {
  return status === null ? taskStore : taskStore.filter((task) => task.status === status);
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
 * Answers one request under its kind's settings in force when it arrives: late when they are slow,
 * and with a 500 instead of running `respond` when this is the request to fail. Every save and every
 * skip/take read goes through it.
 */
async function answerAs<TResponse extends Response>(
  kind: RequestKind,
  respond: () => TResponse,
): Promise<TResponse | HttpResponse<null>> {
  const settings = answerSettings[kind];
  const { slow, failNext } = settings;
  settings.failNext = false;
  if (slow) await delay(SLOW_ANSWER_MS);
  return failNext ? new HttpResponse(null, { status: 500 }) : respond();
}

/** The two simulation endpoints that change how one kind of request is answered. */
const answerSettingHandlers = (kind: RequestKind) => [
  http.post<never, SlowSetting>(`/api/sim/slow-${kind}s`, async ({ request }) => {
    const { enabled } = await request.json();
    answerSettings[kind].slow = enabled;
    return HttpResponse.json({ enabled });
  }),
  http.post(`/api/sim/fail-next-${kind}`, () => {
    answerSettings[kind].failNext = true;
    return new HttpResponse(null, { status: 204 });
  }),
];

/** HTTP-only request handlers of the fake API, safe for Node Vitest (`msw/node`). */
export const handlers = [
  // `?status=` filters the list. Without `?skip=&take=` it comes whole, in store order, which is id
  // order: a new task goes last and an edit keeps a task's place. With them it is a `TaskPage`,
  // newest first.
  http.get('/api/tasks', ({ request }) => {
    const query = new URL(request.url).searchParams;
    const status = query.get('status');
    const skip = query.get('skip');
    const take = query.get('take');
    if (skip === null || take === null) return HttpResponse.json(tasksWithStatus(status));

    return answerAs('page', () => {
      const newestFirst = [...tasksWithStatus(status)].reverse();
      const start = Number(skip);
      const page: TaskPage = {
        items: newestFirst.slice(start, start + Number(take)),
        total: newestFirst.length,
      };
      return HttpResponse.json(page);
    });
  }),
  http.get<{ id: string }>('/api/tasks/:id', ({ params }) => {
    const task = findTaskById(params.id);
    return task ? HttpResponse.json(task) : new HttpResponse(null, { status: 404 });
  }),
  http.patch<{ id: string }, TaskPatch>('/api/tasks/:id', async ({ params, request }) => {
    const patch = await request.json();
    return answerAs('save', () => {
      const updated = patchTask(params.id, patch);
      return updated ? HttpResponse.json(updated) : new HttpResponse(null, { status: 404 });
    });
  }),
  http.post<never, NewTask>('/api/tasks', async ({ request }) => {
    const newTask = await request.json();
    return answerAs('save', () => HttpResponse.json(createTask(newTask), { status: 201 }));
  }),
  http.delete<{ id: string }>('/api/tasks/:id', ({ params }) =>
    answerAs('save', () => new HttpResponse(null, { status: deleteTask(params.id) ? 204 : 404 })),
  ),
  http.post<never, AddTasksRequest>('/api/sim/add-tasks', async ({ request }) => {
    const { count } = await request.json();
    for (let added = 0; added < count; added++) createTask({ title: `Task ${lastTaskId + 1}` });
    return new HttpResponse(null, { status: 204 });
  }),
  ...answerSettingHandlers('save'),
  ...answerSettingHandlers('page'),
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
