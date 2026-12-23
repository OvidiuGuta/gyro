import {
  handlers,
  resetTaskStore,
  tasks as seed,
  type Task,
  type TaskPage,
  type TaskPatch,
} from '@gyro/mocks';
import { getResponse } from 'msw';

const [, target] = seed;

/**
 * Answers a request straight from the handlers. Node's `fetch` keeps timers of its own, which a
 * frozen clock would catch too and carry over into the next test.
 */
async function request(path: string, init?: RequestInit): Promise<Response> {
  const url = new URL(path, globalThis.location.href);
  const response = await getResponse(handlers, new Request(url, init));
  if (!response) throw new Error(`No handler for ${init?.method ?? 'GET'} ${path}`);
  return response;
}

function post(path: string, body?: unknown): Promise<Response> {
  return request(path, { method: 'POST', body: JSON.stringify(body) });
}

function save(patch: TaskPatch): Promise<Response> {
  return request(`/api/tasks/${target.id}`, { method: 'PATCH', body: JSON.stringify(patch) });
}

function create(title: string): Promise<Response> {
  return post('/api/tasks', { title });
}

function remove(id: string): Promise<Response> {
  return request(`/api/tasks/${id}`, { method: 'DELETE' });
}

async function readAll(): Promise<Task[]> {
  const response = await request('/api/tasks');
  // Safe: the mock endpoint always serializes its task store.
  return (await response.json()) as Task[];
}

async function readPage(query: string): Promise<TaskPage> {
  const response = await request(`/api/tasks?${query}`);
  // Safe: the mock endpoint always serializes a `TaskPage` for a skip/take read that succeeds.
  return (await response.json()) as TaskPage;
}

async function readTarget(): Promise<Task> {
  const response = await request(`/api/tasks/${target.id}`);
  // Safe: the mock endpoint always serializes a `Task` for a seeded id.
  return (await response.json()) as Task;
}

// Time is frozen, so a request that settles without `vi.advanceTimersByTimeAsync` was not slowed.
describe('@gyro/mocks save settings', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('holds a save back while slow saves is on, without holding back reads, and answers at once when off', async () => {
    const enabled = await post('/api/sim/slow-saves', { enabled: true });
    expect(await enabled.json()).toEqual({ enabled: true });

    let settled = false;
    const slowSave = save({ title: 'Saved slowly' }).finally(() => (settled = true));
    await vi.waitFor(() => expect(vi.getTimerCount()).toBeGreaterThan(0));
    expect(await readTarget()).toEqual(target);
    expect(settled).toBe(false);

    await vi.runAllTimersAsync();
    expect((await slowSave).status).toBe(200);
    expect((await readTarget()).title).toBe('Saved slowly');

    const disabled = await post('/api/sim/slow-saves', { enabled: false });
    expect(await disabled.json()).toEqual({ enabled: false });
    expect((await save({ title: 'Saved fast' })).status).toBe(200);
  });

  it('fails only the next save with a 500 that leaves the task unchanged, and never fails a read', async () => {
    expect((await post('/api/sim/fail-next-save')).ok).toBe(true);

    expect(await readTarget()).toEqual(target);
    expect((await save({ title: 'Lost' })).status).toBe(500);
    expect(await readTarget()).toEqual(target);

    expect((await save({ title: 'Kept' })).status).toBe(200);
    expect((await readTarget()).title).toBe('Kept');
  });

  it.each([
    { kind: 'create', run: () => create('Slowly made'), status: 201, count: seed.length + 1 },
    { kind: 'delete', run: () => remove(target.id), status: 204, count: seed.length - 1 },
  ])(
    'holds a $kind back while slow saves is on, storing it only once it answers',
    async ({ run, status, count }) => {
      await post('/api/sim/slow-saves', { enabled: true });

      const slowSave = run();
      await vi.waitFor(() => expect(vi.getTimerCount()).toBeGreaterThan(0));
      expect(await readAll()).toEqual(seed);

      await vi.runAllTimersAsync();
      expect((await slowSave).status).toBe(status);
      expect(await readAll()).toHaveLength(count);
    },
  );

  it.each([
    { kind: 'create', run: () => create('Lost') },
    { kind: 'delete', run: () => remove(target.id) },
  ])('fails a $kind once with a 500 that leaves the tasks unchanged', async ({ run }) => {
    await post('/api/sim/fail-next-save');

    expect((await run()).status).toBe(500);
    expect(await readAll()).toEqual(seed);

    expect((await run()).ok).toBe(true);
    expect(await readAll()).not.toEqual(seed);
  });

  it('turns both settings off on resetTaskStore()', async () => {
    await post('/api/sim/slow-saves', { enabled: true });
    await post('/api/sim/fail-next-save');

    resetTaskStore();

    expect((await save({ title: 'Saved after reset' })).status).toBe(200);
  });
});

describe('@gyro/mocks task ids', () => {
  const createdId = async (title: string): Promise<string> => {
    const response = await create(title);
    // Safe: the mock endpoint always serializes the created `Task`.
    return ((await response.json()) as Task).id;
  };

  it('never gives a new task the id of a deleted one, until resetTaskStore()', async () => {
    expect(await createdId('First')).toBe('4');
    expect((await remove('4')).status).toBe(204);
    expect(await createdId('Second')).toBe('5');

    resetTaskStore();

    expect(await createdId('After reset')).toBe('4');
  });
});

describe('@gyro/mocks task pages', () => {
  const ids = (items: readonly Task[]) => items.map(({ id }) => Number(id));
  /** Task ids from the newest, `first`, down to `last`. */
  const idsDown = (first: number, last: number) =>
    Array.from({ length: first - last + 1 }, (_, index) => first - index);

  it('adds as many tasks as asked, last in the full list and first in the pages', async () => {
    expect((await post('/api/sim/add-tasks', { count: 100 })).ok).toBe(true);

    const all = await readAll();
    expect(all.slice(0, seed.length)).toEqual(seed);
    expect(ids(all)).toEqual(idsDown(103, 1).reverse());
    expect(ids((await readPage('skip=0&take=2')).items)).toEqual([103, 102]);
  });

  it('serves the 21st to 40th newest tasks with the full count', async () => {
    await post('/api/sim/add-tasks', { count: 100 });

    const page = await readPage('skip=20&take=20');

    expect(ids(page.items)).toEqual(idsDown(83, 64));
    expect(page.total).toBe(103);
  });

  it('narrows both the items and the total by status', async () => {
    expect(await readPage('skip=1&take=1&status=open')).toEqual({ items: [seed[1]], total: 2 });
    expect(await readPage('skip=0&take=20&status=done')).toEqual({ items: [seed[0]], total: 1 });
  });

  it('serves no items past the end, with the right total', async () => {
    expect(await readPage('skip=20&take=20')).toEqual({ items: [], total: seed.length });
  });
});

// Time is frozen, so a request that settles without `vi.runAllTimersAsync` was not slowed.
describe('@gyro/mocks page settings', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('holds only skip/take reads back while slow pages is on, and answers them at once when off', async () => {
    const enabled = await post('/api/sim/slow-pages', { enabled: true });
    expect(await enabled.json()).toEqual({ enabled: true });

    let settled = false;
    const slowPage = readPage('skip=0&take=20').finally(() => (settled = true));
    await vi.waitFor(() => expect(vi.getTimerCount()).toBeGreaterThan(0));
    expect(await readAll()).toEqual(seed);
    expect(await readTarget()).toEqual(target);
    expect((await remove(target.id)).status).toBe(204);
    expect(settled).toBe(false);

    await vi.runAllTimersAsync();
    const withoutTarget: TaskPage = { items: [seed[2], seed[0]], total: 2 };
    expect(await slowPage).toEqual(withoutTarget);

    const disabled = await post('/api/sim/slow-pages', { enabled: false });
    expect(await disabled.json()).toEqual({ enabled: false });
    expect(await readPage('skip=0&take=20')).toEqual(withoutTarget);
  });

  it('fails only the next skip/take read with a 500, and no other read or save', async () => {
    expect((await post('/api/sim/fail-next-page')).ok).toBe(true);

    expect(await readAll()).toEqual(seed);
    expect(await readTarget()).toEqual(target);
    expect((await create('Kept')).status).toBe(201);
    expect((await request('/api/tasks?skip=0&take=20')).status).toBe(500);

    expect((await readPage('skip=0&take=20')).total).toBe(seed.length + 1);
  });

  it('brings back the seed tasks and turns both settings off on resetTaskStore()', async () => {
    await post('/api/sim/add-tasks', { count: 5 });
    await post('/api/sim/slow-pages', { enabled: true });
    await post('/api/sim/fail-next-page');

    resetTaskStore();

    expect(await readPage('skip=0&take=20')).toEqual({
      items: [...seed].reverse(),
      total: seed.length,
    });
  });
});
