import type {
  CreateTaskInput,
  Task,
  TaskListQuery,
  TaskListResponse,
  TaskStatus,
  TaskSummary,
  UpdateTaskInput,
} from '../domain/task';

export const DEFAULT_SEED_TASKS: readonly Task[] = [
  {
    id: 'task-1',
    title: 'Design tag invalidation contract',
    status: 'open',
    updatedAt: '2026-01-01T10:00:00.000Z',
    version: 1,
  },
  {
    id: 'task-2',
    title: 'Implement in-flight request deduplication',
    status: 'open',
    updatedAt: '2026-01-01T10:05:00.000Z',
    version: 1,
  },
  {
    id: 'task-3',
    title: 'Wire MSW REST handlers',
    status: 'done',
    updatedAt: '2026-01-01T10:10:00.000Z',
    version: 1,
  },
  {
    id: 'task-4',
    title: 'Add SSE invalidation coalescing',
    status: 'open',
    updatedAt: '2026-01-01T10:15:00.000Z',
    version: 1,
  },
  {
    id: 'task-5',
    title: 'Verify optimistic rollback races',
    status: 'open',
    updatedAt: '2026-01-01T10:20:00.000Z',
    version: 1,
  },
  {
    id: 'task-6',
    title: 'Document upfront stress-test criteria',
    status: 'done',
    updatedAt: '2026-01-01T10:25:00.000Z',
    version: 1,
  },
];

export interface TaskStore {
  list(query?: TaskListQuery): TaskListResponse;
  getById(id: string): Task | undefined;
  summary(): TaskSummary;
  create(input: CreateTaskInput): Task;
  update(id: string, patch: Omit<UpdateTaskInput, 'id'>): Task | undefined;
  delete(id: string): boolean;
  reset(seed?: readonly Task[]): void;
}

function cloneTasks(tasks: readonly Task[]): Task[] {
  return tasks.map((task) => ({ ...task }));
}

export function createTaskStore(initialSeed: readonly Task[] = DEFAULT_SEED_TASKS): TaskStore {
  let seed = cloneTasks(initialSeed);
  let tasks = cloneTasks(seed);
  let nextId = tasks.length + 1;

  return {
    list(query: TaskListQuery = {}): TaskListResponse {
      const filtered = query.status
        ? tasks.filter((task) => task.status === query.status)
        : tasks;

      let startIndex = 0;
      if (query.cursor) {
        const cursorIndex = filtered.findIndex((task) => task.id === query.cursor);
        startIndex = cursorIndex >= 0 ? cursorIndex + 1 : filtered.length;
      }

      const limit = query.limit !== undefined && query.limit > 0 ? query.limit : filtered.length;
      const items = filtered.slice(startIndex, startIndex + limit).map((task) => ({ ...task }));
      const hasMore = startIndex + items.length < filtered.length;
      const lastItem = items[items.length - 1];
      const nextCursor = hasMore && lastItem ? lastItem.id : null;

      return {
        items,
        nextCursor,
        total: filtered.length,
      };
    },

    getById(id: string): Task | undefined {
      const found = tasks.find((task) => task.id === id);
      return found ? { ...found } : undefined;
    },

    summary(): TaskSummary {
      let open = 0;
      let done = 0;
      for (const task of tasks) {
        if (task.status === 'open') {
          open += 1;
        } else {
          done += 1;
        }
      }
      return {
        total: tasks.length,
        open,
        done,
      };
    },

    create(input: CreateTaskInput): Task {
      const status: TaskStatus = input.status ?? 'open';
      const task: Task = {
        id: `task-${nextId++}`,
        title: input.title,
        status,
        updatedAt: new Date().toISOString(),
        version: 1,
      };
      tasks.push(task);
      return { ...task };
    },

    update(id: string, patch: Omit<UpdateTaskInput, 'id'>): Task | undefined {
      const index = tasks.findIndex((task) => task.id === id);
      if (index === -1) {
        return undefined;
      }
      const existing = tasks[index]!;
      const updated: Task = {
        ...existing,
        title: patch.title ?? existing.title,
        status: patch.status ?? existing.status,
        updatedAt: new Date().toISOString(),
        version: existing.version + 1,
      };
      tasks[index] = updated;
      return { ...updated };
    },

    delete(id: string): boolean {
      const index = tasks.findIndex((task) => task.id === id);
      if (index === -1) {
        return false;
      }
      tasks.splice(index, 1);
      return true;
    },

    reset(nextSeed?: readonly Task[]): void {
      if (nextSeed) {
        seed = cloneTasks(nextSeed);
      }
      tasks = cloneTasks(seed);
      nextId = tasks.length + 1;
    },
  };
}
