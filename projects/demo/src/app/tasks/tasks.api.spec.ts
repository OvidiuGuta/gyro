import { HttpErrorResponse, provideHttpClient, withFetch } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { resetTaskStore, tasks as seed } from '@gyro/mocks';
import { SchemaValidationError } from 'ng-gyro';
import { testDefinition } from 'ng-gyro/testing';
import { taskTags } from './task-tags';
import * as tasks from './tasks.api';

describe('tasks.list', () => {
  it('requests GET /api/tasks through Angular HttpClient', async () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const httpTesting = TestBed.inject(HttpTestingController);
    const list = testDefinition(tasks.list);

    const pending = list.run();
    const req = httpTesting.expectOne('/api/tasks');
    expect(req.request.method).toBe('GET');
    req.flush(seed);

    await expect(pending).resolves.toEqual(seed);
    httpTesting.verify();
  });

  it('resolves the tasks GET /api/tasks serves', async () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(withFetch())] });
    const list = testDefinition(tasks.list);

    await expect(list.run()).resolves.toEqual(seed);
  });

  it('tags the task list with taskTags.all()', () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const list = testDefinition(tasks.list);

    expect(list.tags()).toEqual([taskTags.all()]);
  });
});

describe('tasks.byId', () => {
  it('requests GET /api/tasks/:id through Angular HttpClient', async () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const httpTesting = TestBed.inject(HttpTestingController);
    const byId = testDefinition(tasks.byId);

    const pending = byId.run('2');
    const req = httpTesting.expectOne('/api/tasks/2');
    expect(req.request.method).toBe('GET');
    req.flush(seed[1]);

    await expect(pending).resolves.toEqual(seed[1]);
    httpTesting.verify();
  });

  it('resolves the task GET /api/tasks/:id serves', async () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(withFetch())] });
    const byId = testDefinition(tasks.byId);

    await expect(byId.run('2')).resolves.toEqual(seed[1]);
  });

  it('rejects with the 404 HttpErrorResponse the mocks send for an unknown id', async () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(withFetch())] });
    const byId = testDefinition(tasks.byId);

    const failure = byId.run('missing');

    await expect(failure).rejects.toBeInstanceOf(HttpErrorResponse);
    await expect(failure).rejects.toMatchObject({ status: 404 });
  });

  it('rejects with a SchemaValidationError when the API serves a task that breaks the schema', async () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const httpTesting = TestBed.inject(HttpTestingController);
    const byId = testDefinition(tasks.byId);

    const failure = byId.run('2');
    httpTesting.expectOne('/api/tasks/2').flush({ ...seed[1], status: 'archived' });

    await expect(failure).rejects.toBeInstanceOf(SchemaValidationError);
    await expect(failure).rejects.toMatchObject({ issues: [{ path: ['status'] }] });
    httpTesting.verify();
  });

  it('tags the task detail query with taskTags.byId(id)', () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const byId = testDefinition(tasks.byId);

    expect(byId.tags('2')).toEqual([taskTags.byId('2')]);
  });
});

describe('tasks.update', () => {
  it('requests PATCH /api/tasks/:id with the patch body through Angular HttpClient', async () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const httpTesting = TestBed.inject(HttpTestingController);
    const update = testDefinition(tasks.update);

    const pending = update.run({ id: '2', title: 'Renamed', status: 'done' });
    const req = httpTesting.expectOne('/api/tasks/2');
    expect(req.request.method).toBe('PATCH');
    expect(req.request.body).toEqual({ title: 'Renamed', status: 'done' });
    const updated = { ...seed[1], title: 'Renamed', status: 'done' as const, version: 2 };
    req.flush(updated);

    await expect(pending).resolves.toEqual(updated);
    httpTesting.verify();
  });

  it('patches title and status, bumps version and updatedAt, persists in the store, and resets on resetTaskStore()', async () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(withFetch())] });
    const update = testDefinition(tasks.update);
    const byId = testDefinition(tasks.byId);

    const updated = await update.run({
      id: '2',
      title: 'Renamed workspace task',
      status: 'done',
    });

    expect(updated.id).toBe('2');
    expect(updated.title).toBe('Renamed workspace task');
    expect(updated.status).toBe('done');
    expect(updated.version).toBe(seed[1].version + 1);
    expect(updated.updatedAt).not.toBe(seed[1].updatedAt);
    await expect(byId.run('2')).resolves.toEqual(updated);

    resetTaskStore();
    await expect(byId.run('2')).resolves.toEqual(seed[1]);
  });

  it('rejects with the 404 HttpErrorResponse the mocks send for an unknown id', async () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(withFetch())] });
    const update = testDefinition(tasks.update);

    const failure = update.run({ id: 'missing', title: 'Nope' });

    await expect(failure).rejects.toBeInstanceOf(HttpErrorResponse);
    await expect(failure).rejects.toMatchObject({ status: 404 });
  });

  it('invalidates both the task list tag and the updated task tag', () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const update = testDefinition(tasks.update);

    expect(update.invalidates({ id: '2', title: 'Renamed' }, seed[1])).toEqual([
      taskTags.all(),
      taskTags.byId('2'),
    ]);
  });

  it('rejects with a SchemaValidationError when PATCH returns an invalid task', async () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const httpTesting = TestBed.inject(HttpTestingController);
    const update = testDefinition(tasks.update);

    const failure = update.run({ id: '2', title: 'Renamed' });
    httpTesting.expectOne('/api/tasks/2').flush({ ...seed[1], status: 'archived' });

    await expect(failure).rejects.toBeInstanceOf(SchemaValidationError);
    await expect(failure).rejects.toMatchObject({ issues: [{ path: ['status'] }] });
    httpTesting.verify();
  });
});

describe('tasks.simulateRealtime', () => {
  it('posts to /api/sim/:kind with an optional task id through Angular HttpClient', async () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const httpTesting = TestBed.inject(HttpTestingController);
    const simulate = testDefinition(tasks.simulateRealtime);

    const pending = simulate.run({ kind: 'ws-push', id: '2' });
    const req = httpTesting.expectOne('/api/sim/ws-push');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ id: '2' });
    req.flush(seed[1]);

    await expect(pending).resolves.toEqual(seed[1]);
    httpTesting.verify();
  });
});

describe('tasks.setSlowSaves', () => {
  it('posts the wanted setting to /api/sim/slow-saves and resolves the one in force', async () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const httpTesting = TestBed.inject(HttpTestingController);
    const setSlowSaves = testDefinition(tasks.setSlowSaves);

    const pending = setSlowSaves.run({ enabled: true });
    const req = httpTesting.expectOne('/api/sim/slow-saves');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ enabled: true });
    req.flush({ enabled: true });

    await expect(pending).resolves.toEqual({ enabled: true });
    httpTesting.verify();
  });
});

describe('tasks.failNextSave', () => {
  it('posts to /api/sim/fail-next-save', async () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const httpTesting = TestBed.inject(HttpTestingController);
    const failNextSave = testDefinition(tasks.failNextSave);

    const pending = failNextSave.run();
    const req = httpTesting.expectOne('/api/sim/fail-next-save');
    expect(req.request.method).toBe('POST');
    req.flush(null, { status: 204, statusText: 'No Content' });

    await expect(pending).resolves.toBeNull();
    httpTesting.verify();
  });
});
