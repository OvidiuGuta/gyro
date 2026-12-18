import { tasks as seed } from '@gyro/mocks';
import * as tasks from './tasks.api';

const ctx = { signal: new AbortController().signal };

describe('tasks.byId', () => {
  it('resolves the task GET /api/tasks/:id serves', async () => {
    await expect(tasks.byId.handler('2', ctx)).resolves.toEqual(seed[1]);
  });

  it('rejects with the 404 the mocks send for an unknown id', async () => {
    await expect(tasks.byId.handler('missing', ctx)).rejects.toThrow('404');
  });
});
