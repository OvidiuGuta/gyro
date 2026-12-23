/*
 * The demo's task queries, mutations, and actions. Import as a group, `import * as tasks from './tasks.api'`,
 * and pass a definition to `injectQuery`, `injectMutation`, or `injectAction`.
 */
import { HttpClient } from '@angular/common/http';
import { inject } from '@angular/core';
import type { AddTasksRequest, NewTask, SlowSetting, Task, TaskPage, TaskPatch } from '@gyro/mocks';
import {
  defineAction,
  defineMutation,
  definePaginatedQuery,
  defineQuery,
  invalidationOnly,
  type OptimisticContext,
} from 'ng-gyro';
import { placeTask } from './place-task';
import { taskTags } from './task-tags';
import { TaskSchema } from './task.schema';
import { temporaryTask } from './temporary-task';

/** Arguments to `tasks.update`: the target task id plus the fields to patch. */
export type UpdateTaskArgs = { readonly id: string } & TaskPatch;

/** Realtime simulation actions exposed by the demo's mock server (`/api/sim/*`). */
export type RealtimeSimulationKind = 'sse-update' | 'sse-burst' | 'sse-drop' | 'ws-push';

/** Arguments to `tasks.simulateRealtime`: the simulation endpoint and optional target task id. */
export interface SimulateRealtimeArgs {
  readonly kind: RealtimeSimulationKind;
  readonly id?: string;
}

/** How many tasks the table shows on a page. */
export const TABLE_PAGE_SIZE = 10;

/**
 * The tasks with the given status, or every task when it is `undefined`, from `GET /api/tasks`.
 * The status is the whole args, so every caller passing `undefined` shares one cache entry.
 */
export const list = defineQuery(() => {
  const http = inject(HttpClient);
  return {
    tags: [taskTags.all()],
    handler: (status?: Task['status']) =>
      http.get<Task[]>('/api/tasks', { params: status ? { status } : {} }),
  };
});

/** One page of the task table, from 1, newest task first, from `GET /api/tasks?skip=&take=`. */
export const page = defineQuery(() => {
  const http = inject(HttpClient);
  return {
    // Invalidation only: it caches a page and its total, not the list of tasks the tag declares.
    tags: [invalidationOnly(taskTags.all())],
    handler: (page: number) =>
      http.get<TaskPage>('/api/tasks', {
        params: { skip: (page - 1) * TABLE_PAGE_SIZE, take: TABLE_PAGE_SIZE },
      }),
  };
});

/**
 * Every task in one growing list, 20 more at a time, newest first, from `GET /api/tasks?skip=&take=`.
 */
export const feed = definePaginatedQuery(() => {
  const http = inject(HttpClient);
  return {
    firstPage: { skip: 0, take: 20 },
    tags: [taskTags.all()],
    handler: (_args, { page }) => http.get<TaskPage>('/api/tasks', { params: page }),
    items: ({ items }) => items,
    // A short page is the last one.
    nextPage: ({ items }, { skip, take }) =>
      items.length < take ? undefined : { skip: skip + take, take },
    // A task created meanwhile pushes one that is already loaded down into the next page.
    itemId: ({ id }) => id,
  };
});

/**
 * The update of a table page that runs `change` on its items when it holds the task `id`. Any other
 * page stays the same object, so the cache sees that nothing changed. The total stays the server's.
 */
const onPageWith =
  (id: string, change: (items: Task[]) => Task[]) =>
  (loaded: TaskPage): TaskPage =>
    loaded.items.some((task) => task.id === id)
      ? { ...loaded, items: change(loaded.items) }
      : loaded;

/**
 * Runs `change` on the task `id` in its place in the feed and on the table page that holds it. A task
 * they do not hold is not added: it may belong to a page that is not loaded.
 */
export function changeInPlace(
  ctx: Pick<OptimisticContext, 'update'>,
  id: string,
  change: (task: Task) => Task,
): void {
  const changeOne = (items: Task[]) => items.map((task) => (task.id === id ? change(task) : task));
  ctx.update(feed, changeOne);
  ctx.update(page, onPageWith(id, changeOne));
}

/** One task by id, from `GET /api/tasks/:id`, validated against `TaskSchema`. */
export const byId = defineQuery(() => {
  const http = inject(HttpClient);
  return {
    handler: (id: string) => http.get(`/api/tasks/${encodeURIComponent(id)}`),
    tags: (id) => [taskTags.byId(id)],
    schema: TaskSchema,
  };
});

/**
 * Updates a task's title and/or status via `PATCH /api/tasks/:id`, invalidating every view of it.
 * The edit shows on every view at once, moving the task between the filtered lists when its status
 * changes, and is undone if the save fails.
 */
export const update = defineMutation(() => {
  const http = inject(HttpClient);
  return {
    handler: ({ id, ...patch }: UpdateTaskArgs) =>
      http.patch(`/api/tasks/${encodeURIComponent(id)}`, patch),
    optimistic: ({ id, ...patch }, ctx) => {
      // The full task, for a list it is about to join. Only the detail page edits, so its query is
      // always cached here, while a deep link may still be loading the lists.
      const edited = ctx.getQueryData(byId, id);
      const edit = (task: Task): Task => ({ ...task, ...patch });
      ctx.update(taskTags.byId(id), edit);
      changeInPlace(ctx, id, edit);
      ctx.update(list, (tasks, status) => {
        // A list's own copy is the newest. A task joins a list only when this edit sets its status.
        const task = tasks.find((item) => item.id === id) ?? (patch.status && edited);
        return task ? placeTask(tasks, edit(task), status) : tasks;
      });
    },
    invalidates: ({ id }) => [taskTags.all(), taskTags.byId(id)],
    schema: TaskSchema,
  };
});

/**
 * Creates an open task via `POST /api/tasks`, resolving the server's copy. A temporary task shows in
 * the lists and at the top of the feed at once, and goes if the save fails. After a success it is
 * still cached, so the caller swaps it for the server's copy with `replaceTemporary` and
 * `replaceTemporaryInFeed`. The table shows the new task once it has refetched.
 */
export const create = defineMutation(() => {
  const http = inject(HttpClient);
  let createCount = 0;
  return {
    handler: (task: NewTask) => http.post('/api/tasks', task),
    optimistic: ({ title }, ctx) => {
      // Built once, out here: the update runs again whenever newer data arrives.
      const added = temporaryTask(title, ++createCount);
      ctx.update(list, (tasks, status) => placeTask(tasks, added, status));
      ctx.update(feed, (tasks) => [added, ...tasks]);
    },
    invalidates: [taskTags.all()],
    schema: TaskSchema,
  };
});

/**
 * Deletes a task via `DELETE /api/tasks/:id`. It leaves every list, the feed and the table at once,
 * and comes back if the save fails. A 404 is a failure like any other: the refetch then drops the
 * task for good.
 */
export const remove = defineMutation(() => {
  const http = inject(HttpClient);
  return {
    handler: (id: string) => http.delete<null>(`/api/tasks/${encodeURIComponent(id)}`),
    optimistic: (id, ctx) => {
      const drop = (tasks: Task[]) => tasks.filter((task) => task.id !== id);
      // By tag, as the lists and the feed all hold `Task[]`. A table page does not.
      ctx.update(taskTags.all(), drop);
      ctx.update(page, onPageWith(id, drop));
    },
    invalidates: (id) => [taskTags.all(), taskTags.byId(id)],
  };
});

/** Triggers one mock server realtime simulation (`POST /api/sim/*`) without touching the cache. */
export const simulateRealtime = defineAction(() => {
  const http = inject(HttpClient);
  return {
    handler: ({ kind, id }: SimulateRealtimeArgs) =>
      http.post<Task>(`/api/sim/${kind}`, id ? { id } : {}),
  };
});

/** Adds many tasks at once to the mock server (`POST /api/sim/add-tasks`), refreshing every list. */
export const addTasks = defineMutation(() => {
  const http = inject(HttpClient);
  return {
    handler: (request: AddTasksRequest) => http.post<null>('/api/sim/add-tasks', request),
    invalidates: [taskTags.all()],
  };
});

/** An action that turns one of the mock server's slow settings on or off, resolving the setting now in force. */
const defineSlowSetting = (path: string) =>
  defineAction(() => {
    const http = inject(HttpClient);
    return { handler: (setting: SlowSetting) => http.post<SlowSetting>(path, setting) };
  });

/** An action that makes the mock server answer the next request of one kind with a 500. */
const defineFailNext = (path: string) =>
  defineAction(() => {
    const http = inject(HttpClient);
    return { handler: () => http.post<null>(path, null) };
  });

/** Turns slow saves on or off. */
export const setSlowSaves = defineSlowSetting('/api/sim/slow-saves');

/** Fails the next save. */
export const failNextSave = defineFailNext('/api/sim/fail-next-save');

/** Turns slow skip/take reads of the task list on or off. */
export const setSlowPages = defineSlowSetting('/api/sim/slow-pages');

/** Fails the next skip/take read of the task list. */
export const failNextPage = defineFailNext('/api/sim/fail-next-page');
