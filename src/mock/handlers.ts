import { delay, http, HttpResponse } from 'msw';
import type { CreateTaskInput, TaskStatus, UpdateTaskInput } from '../domain/task';
import type { TaskStore } from './task-store';

export interface RequestLogEntry {
  readonly method: string;
  readonly url: string;
}

export interface SimulatedFailure {
  readonly status: number;
  readonly message: string;
}

export interface TaskHandlerOptions {
  readonly onRequest?: (entry: RequestLogEntry) => void;
  readonly delayMs?: number | (() => number);
  readonly shouldFail?: (entry: RequestLogEntry) => boolean | SimulatedFailure;
}

function parseStatus(value: string | null): TaskStatus | undefined {
  if (value === 'open' || value === 'done') {
    return value;
  }
  return undefined;
}

function parseLimit(value: string | null): number | undefined {
  if (!value) {
    return undefined;
  }
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

export function createTaskHandlers(store: TaskStore, options: TaskHandlerOptions = {}) {
  const maybeDelay = async () => {
    const ms = typeof options.delayMs === 'function' ? options.delayMs() : options.delayMs;
    if (ms && ms > 0) {
      await delay(ms);
    }
  };

  const record = (request: Request): RequestLogEntry => {
    const entry: RequestLogEntry = {
      method: request.method,
      url: request.url,
    };
    options.onRequest?.(entry);
    return entry;
  };

  const maybeFail = (entry: RequestLogEntry) => {
    const result = options.shouldFail?.(entry);
    if (!result) {
      return null;
    }
    if (result === true) {
      return HttpResponse.json({ message: `Simulated failure for ${entry.method} ${entry.url}` }, { status: 500 });
    }
    return HttpResponse.json({ message: result.message }, { status: result.status });
  };

  return [
    http.get('/api/tasks', async ({ request }) => {
      record(request);
      await maybeDelay();

      const url = new URL(request.url);
      const status = parseStatus(url.searchParams.get('status'));
      const cursor = url.searchParams.get('cursor') ?? undefined;
      const limit = parseLimit(url.searchParams.get('limit'));

      return HttpResponse.json(store.list({ status, cursor, limit }));
    }),

    http.get('/api/tasks/summary', async ({ request }) => {
      record(request);
      await maybeDelay();

      return HttpResponse.json(store.summary());
    }),

    http.get('/api/tasks/:id', async ({ request, params }) => {
      record(request);
      await maybeDelay();

      const id = String(params.id);
      const task = store.getById(id);
      if (!task) {
        return HttpResponse.json({ message: `Task ${id} not found` }, { status: 404 });
      }
      return HttpResponse.json(task);
    }),

    http.post('/api/tasks', async ({ request }) => {
      const entry = record(request);
      await maybeDelay();
      const failure = maybeFail(entry);
      if (failure) {
        return failure;
      }

      const body = (await request.json()) as CreateTaskInput;
      const created = store.create(body);
      return HttpResponse.json(created, { status: 201 });
    }),

    http.patch('/api/tasks/:id', async ({ request, params }) => {
      const entry = record(request);
      await maybeDelay();
      const failure = maybeFail(entry);
      if (failure) {
        return failure;
      }

      const id = String(params.id);
      const body = (await request.json()) as Omit<UpdateTaskInput, 'id'>;
      const updated = store.update(id, body);
      if (!updated) {
        return HttpResponse.json({ message: `Task ${id} not found` }, { status: 404 });
      }
      return HttpResponse.json(updated);
    }),

    http.delete('/api/tasks/:id', async ({ request, params }) => {
      const entry = record(request);
      await maybeDelay();
      const failure = maybeFail(entry);
      if (failure) {
        return failure;
      }

      const id = String(params.id);
      const deleted = store.delete(id);
      if (!deleted) {
        return HttpResponse.json({ message: `Task ${id} not found` }, { status: 404 });
      }
      return HttpResponse.json({ id, deleted: true });
    }),
  ];
}
