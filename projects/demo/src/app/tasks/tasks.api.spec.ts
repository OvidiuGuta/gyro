import { TestBed } from '@angular/core/testing';
import { resetTaskStore, tasks as seed } from '@gyro/mocks';
import { SchemaValidationError } from 'ng-gyro';
import { ApiClient } from '../api-client';
import { taskTags } from './task-tags';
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

  it('rejects with a SchemaValidationError when the API serves a task that breaks the schema', async () => {
    TestBed.configureTestingModule({
      providers: [
        { provide: ApiClient, useValue: { get: async () => ({ ...seed[1], status: 'archived' }) } },
      ],
    });
    const byId = TestBed.runInInjectionContext(tasks.byId.setup);

    const failure = byId.handler('2', ctx);

    await expect(failure).rejects.toBeInstanceOf(SchemaValidationError);
    await expect(failure).rejects.toMatchObject({ issues: [{ path: ['status'] }] });
  });
});

describe('tasks.update', () => {
  it('patches title and status, bumps version and updatedAt, persists in the store, and resets on resetTaskStore()', async () => {
    const update = TestBed.runInInjectionContext(tasks.update.setup);
    const byId = TestBed.runInInjectionContext(tasks.byId.setup);

    const updated = await update.handler(
      { id: '2', title: 'Renamed workspace task', status: 'done' },
      ctx,
    );

    expect(updated.id).toBe('2');
    expect(updated.title).toBe('Renamed workspace task');
    expect(updated.status).toBe('done');
    expect(updated.version).toBe(seed[1].version + 1);
    expect(updated.updatedAt).not.toBe(seed[1].updatedAt);
    await expect(byId.handler('2', ctx)).resolves.toEqual(updated);

    resetTaskStore();
    await expect(byId.handler('2', ctx)).resolves.toEqual(seed[1]);
  });

  it('rejects with the 404 the mocks send for an unknown id', async () => {
    const update = TestBed.runInInjectionContext(tasks.update.setup);

    await expect(update.handler({ id: 'missing', title: 'Nope' }, ctx)).rejects.toThrow('404');
  });

  it('invalidates both the task list tag and the updated task tag', () => {
    const update = TestBed.runInInjectionContext(tasks.update.setup);

    expect(update.invalidates({ id: '2', title: 'Renamed' }, seed[1])).toEqual([
      taskTags.all(),
      taskTags.byId('2'),
    ]);
  });

  it('rejects with a SchemaValidationError when PATCH returns an invalid task', async () => {
    TestBed.configureTestingModule({
      providers: [
        {
          provide: ApiClient,
          useValue: { patch: async () => ({ ...seed[1], status: 'archived' }) },
        },
      ],
    });
    const update = TestBed.runInInjectionContext(tasks.update.setup);

    const failure = update.handler({ id: '2', title: 'Renamed' }, ctx);

    await expect(failure).rejects.toBeInstanceOf(SchemaValidationError);
    await expect(failure).rejects.toMatchObject({ issues: [{ path: ['status'] }] });
  });
});
