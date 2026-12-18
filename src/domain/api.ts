import {
  defineMutation,
  definePaginatedQuery,
  defineQuery,
  defineTag,
  type PaginatedFetchContext,
  type QueryFetchContext,
} from '../engine/define';
import type {
  CreateTaskInput,
  Task,
  TaskListQuery,
  TaskListResponse,
  TaskStatus,
  TaskSummary,
  UpdateTaskInput,
} from './task';

export const taskTags = {
  all: defineTag('tasks'),
  summary: defineTag('tasks:summary'),
  byId: defineTag((id: string) => `task:${id}` as const),
  byStatus: defineTag((status: TaskStatus) => `tasks:status:${status}` as const),
} as const;

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} for ${init?.method ?? 'GET'} ${url}`);
  }
  return (await response.json()) as T;
}

async function fetchTaskList(args: TaskListQuery, ctx: QueryFetchContext): Promise<TaskListResponse> {
  const params = new URLSearchParams();
  if (args.status) {
    params.set('status', args.status);
  }
  if (args.cursor) {
    params.set('cursor', args.cursor);
  }
  if (args.limit !== undefined) {
    params.set('limit', String(args.limit));
  }
  const qs = params.toString();
  const url = qs ? `/api/tasks?${qs}` : '/api/tasks';
  return fetchJson<TaskListResponse>(url, { signal: ctx.signal });
}

const tasksList = defineQuery({
  key: 'tasks.list',
  tags: (args) =>
    args.status ? [taskTags.all(), taskTags.byStatus(args.status)] : [taskTags.all()],
  fetch: fetchTaskList,
});

const tasksListFiltered = defineQuery({
  key: 'tasks.listFiltered',
  tags: (args) => (args.status ? [taskTags.byStatus(args.status)] : [taskTags.all()]),
  fetch: fetchTaskList,
});

const tasksFeed = definePaginatedQuery({
  key: 'tasks.feed',
  tags: (args) =>
    args.status ? [taskTags.all(), taskTags.byStatus(args.status)] : [taskTags.all()],
  fetchPage: (args: { status?: TaskStatus; limit?: number }, ctx: PaginatedFetchContext) =>
    fetchTaskList({ status: args.status, limit: args.limit, cursor: ctx.cursor }, ctx),
  getItems: (page) => page.items,
  getNextCursor: (page) => page.nextCursor,
  getItemId: (task) => task.id,
});

const tasksById = defineQuery({
  key: 'tasks.byId',
  tags: (args) => [taskTags.byId(args.id)],
  fetch: async (args: { id: string }, ctx: QueryFetchContext) => {
    return fetchJson<Task>(`/api/tasks/${encodeURIComponent(args.id)}`, {
      signal: ctx.signal,
    });
  },
});

const tasksSummary = defineQuery({
  key: 'tasks.summary',
  tags: () => [taskTags.summary()],
  fetch: async (_args: void, ctx: QueryFetchContext) => {
    return fetchJson<TaskSummary>('/api/tasks/summary', { signal: ctx.signal });
  },
});

function patchTaskInList(
  prev: TaskListResponse | undefined,
  args: UpdateTaskInput,
): TaskListResponse | undefined {
  if (!prev) {
    return undefined;
  }
  let changed = false;
  const items = prev.items.map((item) => {
    if (item.id !== args.id) {
      return item;
    }
    changed = true;
    return {
      ...item,
      ...(args.title !== undefined ? { title: args.title } : {}),
      ...(args.status !== undefined ? { status: args.status } : {}),
    };
  });
  return changed ? { ...prev, items } : prev;
}

export const api = {
  tasks: {
    list: tasksList,
    listFiltered: tasksListFiltered,
    feed: tasksFeed,
    byId: tasksById,
    summary: tasksSummary,

    create: defineMutation({
      key: 'tasks.create',
      invalidates: (_args, created) => [
        taskTags.all(),
        taskTags.byStatus(created.status),
        taskTags.summary(),
      ],
      mutate: async (args: CreateTaskInput) => {
        return fetchJson<Task>('/api/tasks', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(args),
        });
      },
    }),

    update: defineMutation({
      key: 'tasks.update',
      invalidates: (args, updated) =>
        args.status !== undefined
          ? [
              taskTags.byId(args.id),
              taskTags.all(),
              taskTags.byStatus('open'),
              taskTags.byStatus('done'),
              taskTags.summary(),
            ]
          : [
              taskTags.byId(args.id),
              taskTags.all(),
              taskTags.byStatus(updated.status),
              taskTags.summary(),
            ],
      mutate: async (args: UpdateTaskInput) => {
        const { id, ...patch } = args;
        return fetchJson<Task>(`/api/tasks/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(patch),
        });
      },
    }),

    updateOptimistic: defineMutation({
      key: 'tasks.updateOptimistic',
      optimistic: (args, store) => {
        store.setQueryData(tasksById, { id: args.id }, (prev) =>
          prev
            ? {
                ...prev,
                ...(args.title !== undefined ? { title: args.title } : {}),
                ...(args.status !== undefined ? { status: args.status } : {}),
              }
            : prev,
        );
        store.setQueryData(tasksListFiltered, { status: 'open' }, (prev) =>
          patchTaskInList(prev, args),
        );
        store.setQueryData(tasksListFiltered, { status: 'done' }, (prev) =>
          patchTaskInList(prev, args),
        );
        store.setQueryData(tasksList, { status: 'open' }, (prev) => patchTaskInList(prev, args));
        store.setQueryData(tasksList, { status: 'done' }, (prev) => patchTaskInList(prev, args));
      },
      invalidates: (args, updated) =>
        args.status !== undefined
          ? [
              taskTags.byId(args.id),
              taskTags.all(),
              taskTags.byStatus('open'),
              taskTags.byStatus('done'),
              taskTags.summary(),
            ]
          : [
              taskTags.byId(args.id),
              taskTags.all(),
              taskTags.byStatus(updated.status),
              taskTags.summary(),
            ],
      mutate: async (args: UpdateTaskInput) => {
        const { id, ...patch } = args;
        return fetchJson<Task>(`/api/tasks/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(patch),
        });
      },
    }),

    remove: defineMutation({
      key: 'tasks.remove',
      invalidates: (args) => [
        taskTags.byId(args.id),
        taskTags.all(),
        taskTags.byStatus('open'),
        taskTags.byStatus('done'),
        taskTags.summary(),
      ],
      mutate: async (args: { id: string }) => {
        return fetchJson<{ id: string; deleted: boolean }>(
          `/api/tasks/${encodeURIComponent(args.id)}`,
          { method: 'DELETE' },
        );
      },
    }),
  },
} as const;
