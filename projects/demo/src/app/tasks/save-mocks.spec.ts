import { resetTaskStore, tasks as seed, type Task, type TaskPatch } from '@gyro/mocks';

const [, target] = seed;

function post(path: string, body?: unknown): Promise<Response> {
  return fetch(path, { method: 'POST', body: JSON.stringify(body) });
}

function save(patch: TaskPatch): Promise<Response> {
  return fetch(`/api/tasks/${target.id}`, { method: 'PATCH', body: JSON.stringify(patch) });
}

async function readTarget(): Promise<Task> {
  const response = await fetch(`/api/tasks/${target.id}`);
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

  it('turns both settings off on resetTaskStore()', async () => {
    await post('/api/sim/slow-saves', { enabled: true });
    await post('/api/sim/fail-next-save');

    resetTaskStore();

    expect((await save({ title: 'Saved after reset' })).status).toBe(200);
  });
});
