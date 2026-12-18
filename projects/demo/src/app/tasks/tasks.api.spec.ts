import { TestBed } from '@angular/core/testing';
import { tasks as seed } from '@gyro/mocks';
import * as tasks from './tasks.api';

const ctx = { signal: new AbortController().signal };

describe('tasks.list', () => {
  it('resolves the tasks GET /api/tasks serves', async () => {
    const list = TestBed.runInInjectionContext(tasks.list.setup);

    await expect(list.handler(undefined, ctx)).resolves.toEqual(seed);
  });
});

describe('tasks.byId', () => {
  it('resolves the task GET /api/tasks/:id serves', async () => {
    const byId = TestBed.runInInjectionContext(tasks.byId.setup);

    await expect(byId.handler('2', ctx)).resolves.toEqual(seed[1]);
  });

  it('rejects with the 404 the mocks send for an unknown id', async () => {
    const byId = TestBed.runInInjectionContext(tasks.byId.setup);

    await expect(byId.handler('missing', ctx)).rejects.toThrow('404');
  });
});
