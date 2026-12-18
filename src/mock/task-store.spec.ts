import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { setupWorker } from 'msw/browser';
import { createTaskStore, DEFAULT_SEED_TASKS } from './task-store';
import { createTaskHandlers } from './handlers';
import type { Task, TaskListResponse, TaskSummary } from '../domain/task';

describe('MSW task store and REST handlers', () => {
  const store = createTaskStore();
  let requestCount = 0;

  const worker = setupWorker(
    ...createTaskHandlers(store, {
      onRequest: () => {
        requestCount += 1;
      },
    }),
  );

  beforeAll(async () => {
    await worker.start({ quiet: true });
  });

  afterEach(() => {
    store.reset();
    requestCount = 0;
  });

  afterAll(() => {
    worker.stop();
  });

  it('lists tasks with status filtering and cursor pagination', async () => {
    const allRes = await fetch('/api/tasks');
    expect(allRes.status).toBe(200);
    const allData = (await allRes.json()) as TaskListResponse;
    expect(allData.items.length).toBe(DEFAULT_SEED_TASKS.length);
    expect(allData.total).toBe(DEFAULT_SEED_TASKS.length);

    const openRes = await fetch('/api/tasks?status=open');
    const openData = (await openRes.json()) as TaskListResponse;
    expect(openData.items.every((t) => t.status === 'open')).toBe(true);
    expect(openData.total).toBe(openData.items.length);

    const page1Res = await fetch('/api/tasks?limit=2');
    const page1 = (await page1Res.json()) as TaskListResponse;
    expect(page1.items).toHaveLength(2);
    expect(page1.nextCursor).not.toBeNull();

    const page2Res = await fetch(`/api/tasks?limit=2&cursor=${page1.nextCursor}`);
    const page2 = (await page2Res.json()) as TaskListResponse;
    expect(page2.items.length).toBeGreaterThan(0);
    expect(page2.items[0]?.id).not.toBe(page1.items[0]?.id);
    expect(page2.items[0]?.id).not.toBe(page1.items[1]?.id);
    expect(requestCount).toBe(4);
  });

  it('returns task detail, summary, and supports create/patch/delete with reset', async () => {
    const summaryRes = await fetch('/api/tasks/summary');
    expect(summaryRes.status).toBe(200);
    const summary = (await summaryRes.json()) as TaskSummary;
    expect(summary.total).toBe(DEFAULT_SEED_TASKS.length);
    expect(summary.open + summary.done).toBe(summary.total);

    const createRes = await fetch('/api/tasks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'New spike task', status: 'open' }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as Task;
    expect(created.title).toBe('New spike task');
    expect(created.version).toBe(1);

    const getRes = await fetch(`/api/tasks/${created.id}`);
    expect(getRes.status).toBe(200);
    const fetched = (await getRes.json()) as Task;
    expect(fetched.id).toBe(created.id);

    const patchRes = await fetch(`/api/tasks/${created.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Updated spike task', status: 'done' }),
    });
    expect(patchRes.status).toBe(200);
    const updated = (await patchRes.json()) as Task;
    expect(updated.title).toBe('Updated spike task');
    expect(updated.status).toBe('done');
    expect(updated.version).toBe(2);

    const deleteRes = await fetch(`/api/tasks/${created.id}`, { method: 'DELETE' });
    expect(deleteRes.status).toBe(200);

    const missingRes = await fetch(`/api/tasks/${created.id}`);
    expect(missingRes.status).toBe(404);

    store.reset();
    const afterResetRes = await fetch('/api/tasks');
    const afterReset = (await afterResetRes.json()) as TaskListResponse;
    expect(afterReset.total).toBe(DEFAULT_SEED_TASKS.length);
  });
});
