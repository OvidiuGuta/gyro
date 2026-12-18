import { type Task, tasks } from '@gyro/mocks';

// Proves the test setup: fetches reach `@gyro/mocks` through `msw/node`, and unhandled ones fail.
describe('library test setup', () => {
  it('serves GET /api/tasks from @gyro/mocks', async () => {
    const response = await fetch('/api/tasks');
    const body = (await response.json()) as Task[];

    expect(response.status).toBe(200);
    expect(body).toEqual(tasks);
  });

  it('fails a request no handler matches', async () => {
    await expect(fetch('/api/unknown')).rejects.toMatchObject({
      cause: {
        message: expect.stringContaining('"error" strategy for the "onUnhandledFrame" option'),
      },
    });
  });
});
