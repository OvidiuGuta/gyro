import { afterAll, afterEach, beforeAll, describe, expect, expectTypeOf, it } from 'vitest';
import { setupWorker } from 'msw/browser';
import { api, taskTags } from '../domain/api';
import type { Task, TaskListResponse } from '../domain/task';
import { createTaskHandlers } from '../mock/handlers';
import { createTaskStore } from '../mock/task-store';
import { createSpikeClient, formatTimeline } from './client';

function makeSeedTasks(count: number): Task[] {
  return Array.from({ length: count }, (_, idx) => {
    const n = idx + 1;
    return {
      id: `task-${n}`,
      title: `Task ${n}`,
      status: n === 3 ? 'done' : 'open',
      updatedAt: `2026-01-01T10:${String(n).padStart(2, '0')}:00.000Z`,
      version: 1,
    };
  });
}

function waitFor(predicate: () => boolean, timeoutMs = 2000): Promise<void> {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const check = () => {
      if (predicate()) {
        resolve();
        return;
      }
      if (Date.now() - start > timeoutMs) {
        reject(new Error('Timed out waiting for condition'));
        return;
      }
      setTimeout(check, 5);
    };
    check();
  });
}

describe('SpikeClient — cursor-paginated queries and page-aware invalidation', () => {
  const store = createTaskStore(makeSeedTasks(8));
  const requests: Array<{ method: string; url: string }> = [];

  const worker = setupWorker(
    ...createTaskHandlers(store, {
      delayMs: 15,
      onRequest: (entry) => {
        requests.push(entry);
      },
    }),
  );

  beforeAll(async () => {
    await worker.start({ quiet: true });
  });

  afterEach(() => {
    store.reset(makeSeedTasks(8));
    requests.length = 0;
  });

  afterAll(() => {
    worker.stop();
  });

  it('loads successive cursor pages on demand and exposes accumulated items and next-page availability through reactive signals', async () => {
    const client = createSpikeClient();
    const feed = client.paginatedQuery(api.tasks.feed, { limit: 2 });

    expectTypeOf(feed.items()).toEqualTypeOf<readonly Task[]>();
    expectTypeOf(feed.pages()).toEqualTypeOf<readonly TaskListResponse[]>();

    const seenItemCounts: number[] = [];
    const seenHasNext: boolean[] = [];
    feed.items.subscribe((items) => seenItemCounts.push(items.length));
    feed.hasNextPage.subscribe((hasNext) => seenHasNext.push(hasNext));

    expect(feed.status()).toBe('loading');
    expect(feed.isLoading()).toBe(true);

    await waitFor(() => feed.status() === 'success');

    expect(feed.pageCount()).toBe(1);
    expect(feed.hasNextPage()).toBe(true);
    expect(feed.items().map((t) => t.id)).toEqual(['task-1', 'task-2']);

    await feed.loadNextPage();
    expect(feed.pageCount()).toBe(2);
    expect(feed.hasNextPage()).toBe(true);
    expect(feed.items().map((t) => t.id)).toEqual(['task-1', 'task-2', 'task-3', 'task-4']);

    await feed.loadNextPage();
    expect(feed.pageCount()).toBe(3);
    expect(feed.hasNextPage()).toBe(true);
    expect(feed.items().map((t) => t.id)).toEqual([
      'task-1',
      'task-2',
      'task-3',
      'task-4',
      'task-5',
      'task-6',
    ]);

    await feed.loadNextPage();
    expect(feed.pageCount()).toBe(4);
    expect(feed.hasNextPage()).toBe(false);
    expect(feed.items().map((t) => t.id)).toEqual([
      'task-1',
      'task-2',
      'task-3',
      'task-4',
      'task-5',
      'task-6',
      'task-7',
      'task-8',
    ]);

    // Calling loadNextPage when hasNextPage is false is a no-op
    const countBeforeNoop = requests.length;
    await feed.loadNextPage();
    expect(requests.length).toBe(countBeforeNoop);

    expect(seenItemCounts).toEqual([2, 4, 6, 8]);
    expect(seenHasNext).toEqual([true, false]);

    feed.unsubscribe();
  });

  it('reconciles 3 loaded pages on delete, edit, and insert without duplicate or dropped items across page boundaries', async () => {
    const client = createSpikeClient();
    const feed = client.paginatedQuery(api.tasks.feed, { limit: 2 });

    await waitFor(() => feed.status() === 'success');
    await feed.loadNextPage();
    await feed.loadNextPage();
    expect(feed.pageCount()).toBe(3);
    expect(feed.items().map((t) => t.id)).toEqual([
      'task-1',
      'task-2',
      'task-3',
      'task-4',
      'task-5',
      'task-6',
    ]);

    // 1. Delete boundary item task-2 (last item on page 1)
    requests.length = 0;
    await client.mutate(api.tasks.remove, { id: 'task-2' });

    const afterDeleteIds = feed.items().map((t) => t.id);
    const serverFirst6AfterDelete = store.list({}).items.slice(0, 6).map((t) => t.id);
    expect(afterDeleteIds).toEqual(serverFirst6AfterDelete);
    expect(afterDeleteIds).toEqual(['task-1', 'task-3', 'task-4', 'task-5', 'task-6', 'task-7']);
    expect(new Set(afterDeleteIds).size).toBe(afterDeleteIds.length);
    expect(feed.pages().flatMap((p) => p.items.map((t) => t.id))).toEqual(afterDeleteIds);
    expect(feed.pageCount()).toBe(3);
    expect(feed.hasNextPage()).toBe(true);

    // Exactly 3 GET /api/tasks refetches (pages 1..3), never page 4
    const deleteGetRequests = requests.filter(
      (r) => r.method === 'GET' && r.url.includes('/api/tasks'),
    );
    expect(deleteGetRequests).toHaveLength(3);

    // 2. Edit item task-4 on page 2
    requests.length = 0;
    await client.mutate(api.tasks.update, { id: 'task-4', title: 'Edited on page 2' });

    expect(feed.items().find((t) => t.id === 'task-4')?.title).toBe('Edited on page 2');
    expect(feed.items().map((t) => t.id)).toEqual([
      'task-1',
      'task-3',
      'task-4',
      'task-5',
      'task-6',
      'task-7',
    ]);
    expect(new Set(feed.items().map((t) => t.id)).size).toBe(6);

    // 3. Insert a task into an earlier page boundary on a filtered open feed
    const openFeed = client.paginatedQuery(api.tasks.feed, { status: 'open', limit: 2 });
    await waitFor(() => openFeed.status() === 'success');
    await openFeed.loadNextPage();
    await openFeed.loadNextPage();
    // Open tasks currently: task-1, task-4, task-5, task-6, task-7, task-8 (task-3 is 'done')
    expect(openFeed.items().map((t) => t.id)).toEqual([
      'task-1',
      'task-4',
      'task-5',
      'task-6',
      'task-7',
      'task-8',
    ]);

    // Flip task-3 from 'done' to 'open' -> inserts task-3 between task-1 and task-4 (page 1 boundary)
    await client.mutate(api.tasks.update, { id: 'task-3', status: 'open' });
    const afterInsertIds = openFeed.items().map((t) => t.id);
    expect(afterInsertIds).toEqual(['task-1', 'task-3', 'task-4', 'task-5', 'task-6', 'task-7']);
    expect(new Set(afterInsertIds).size).toBe(6);
    expect(openFeed.hasNextPage()).toBe(true);

    // 4. Create a brand new task when dataset has 5 tasks across 3 pages -> page 3 fills cleanly
    feed.unsubscribe();
    openFeed.unsubscribe();

    store.reset(makeSeedTasks(5));
    const smallClient = createSpikeClient();
    const smallFeed = smallClient.paginatedQuery(api.tasks.feed, { limit: 2 });
    await waitFor(() => smallFeed.status() === 'success');
    await smallFeed.loadNextPage();
    await smallFeed.loadNextPage();
    expect(smallFeed.pageCount()).toBe(3);
    expect(smallFeed.items().map((t) => t.id)).toEqual([
      'task-1',
      'task-2',
      'task-3',
      'task-4',
      'task-5',
    ]);
    expect(smallFeed.hasNextPage()).toBe(false);

    const created = await smallClient.mutate(api.tasks.create, { title: 'Newly created task' });
    expect(smallFeed.items().map((t) => t.id)).toEqual([
      'task-1',
      'task-2',
      'task-3',
      'task-4',
      'task-5',
      created.id,
    ]);
    expect(new Set(smallFeed.items().map((t) => t.id)).size).toBe(6);

    smallFeed.unsubscribe();
  });

  it('does not refetch pages that are no longer subscribed on invalidation', async () => {
    const client = createSpikeClient();

    // Subscriber A loads 3 pages
    const subA = client.paginatedQuery(api.tasks.feed, { limit: 2 });
    await waitFor(() => subA.status() === 'success');
    await subA.loadNextPage();
    await subA.loadNextPage();
    expect(subA.pageCount()).toBe(3);

    // Subscriber B joins and loads page 4
    const subB = client.paginatedQuery(api.tasks.feed, { limit: 2 });
    await subB.loadNextPage();
    expect(subB.pageCount()).toBe(4);
    expect(subA.pageCount()).toBe(4);

    // Subscriber B unsubscribes -> page 4 is no longer subscribed
    subB.unsubscribe();
    expect(subA.pageCount()).toBe(3);
    expect(subA.hasNextPage()).toBe(true);

    requests.length = 0;
    await client.invalidate(taskTags.all());

    const getUrls = requests
      .filter((r) => r.method === 'GET' && r.url.includes('/api/tasks'))
      .map((r) => r.url);
    expect(getUrls).toHaveLength(3);
    // Page 4 cursor (task-6) was never requested
    expect(getUrls.some((url) => url.includes('cursor=task-6'))).toBe(false);

    const timelineTypes = client.getTimeline().map((e) => e.type);
    expect(timelineTypes).toContain('paginate:page-inactive');

    // Now unsubscribe A as well -> 0 subscribers -> 0 refetches on invalidation
    subA.unsubscribe();
    requests.length = 0;
    await client.invalidate(taskTags.all());

    expect(requests).toHaveLength(0);
    expect(client.getTimeline().some((e) => e.type === 'cache:stale')).toBe(true);
  });

  it('records multi-page refetch overhead and sequential cursor-chain strategy in the structured timeline', async () => {
    const client = createSpikeClient();
    const feed = client.paginatedQuery(api.tasks.feed, { limit: 2 });

    await waitFor(() => feed.status() === 'success');
    await feed.loadNextPage();
    await feed.loadNextPage();

    client.clearTimeline();
    await client.mutate(api.tasks.update, { id: 'task-4', title: 'Timeline check' });

    const events = client.getTimeline();
    const formatted = formatTimeline(events);

    const revalidateEvents = events.filter((e) => e.type === 'paginate:revalidate');
    expect(revalidateEvents.length).toBeGreaterThanOrEqual(2);
    expect(revalidateEvents[0]?.detail).toContain('pages=3');
    expect(revalidateEvents[0]?.detail).toContain('sequential-cursor-chain');
    expect(revalidateEvents[revalidateEvents.length - 1]?.detail).toContain('fetches=3');

    const fetchStarts = events.filter((e) => e.type === 'fetch:start');
    expect(fetchStarts).toHaveLength(3);
    expect(formatted).toContain('paginate:revalidate');
    expect(formatted).toContain('sequential-cursor-chain');

    feed.unsubscribe();
  });

  it('coalesces overlapping invalidations into a single trailing revalidation and stops early when dataset shrinks', async () => {
    store.reset(makeSeedTasks(5));
    const client = createSpikeClient();
    const feed = client.paginatedQuery(api.tasks.feed, { limit: 2 });

    await waitFor(() => feed.status() === 'success');
    await feed.loadNextPage();
    await feed.loadNextPage();
    expect(feed.pageCount()).toBe(3);

    // Fire two overlapping invalidations while deleting task-5 (shrinks 5 -> 4 items = 2 pages)
    requests.length = 0;
    client.clearTimeline();
    const firstInv = client.invalidate(taskTags.all());
    store.delete('task-5');
    const secondInv = client.invalidate(taskTags.all());
    await Promise.all([firstInv, secondInv]);

    expect(feed.pageCount()).toBe(2);
    expect(feed.hasNextPage()).toBe(false);
    expect(feed.items().map((t) => t.id)).toEqual(['task-1', 'task-2', 'task-3', 'task-4']);
    expect(client.getTimeline().some((e) => e.type === 'invalidate:coalesce')).toBe(true);

    feed.unsubscribe();
  });
});
