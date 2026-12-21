import { HttpErrorResponse, provideHttpClient, withFetch } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { resetTaskStore, tasks as seed } from '@gyro/mocks';
import { SchemaValidationError } from 'ng-gyro';
import { taskTags } from './task-tags';
import * as tasks from './tasks.api';

const ctx = { signal: new AbortController().signal };

describe('tasks.list', () => {
  it('requests GET /api/tasks through Angular HttpClient', async () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const httpTesting = TestBed.inject(HttpTestingController);
    const list = TestBed.runInInjectionContext(tasks.list.setup);

    const pending = list.handler(undefined, ctx);
    const req = httpTesting.expectOne('/api/tasks');
    expect(req.request.method).toBe('GET');
    req.flush(seed);

    await expect(pending).resolves.toEqual(seed);
    httpTesting.verify();
  });

  it('resolves the tasks GET /api/tasks serves', async () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(withFetch())] });
    const list = TestBed.runInInjectionContext(tasks.list.setup);

    await expect(list.handler(undefined, ctx)).resolves.toEqual(seed);
  });
});

describe('tasks.byId', () => {
  it('requests GET /api/tasks/:id through Angular HttpClient', async () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const httpTesting = TestBed.inject(HttpTestingController);
    const byId = TestBed.runInInjectionContext(tasks.byId.setup);

    const pending = byId.handler('2', ctx);
    const req = httpTesting.expectOne('/api/tasks/2');
    expect(req.request.method).toBe('GET');
    req.flush(seed[1]);

    await expect(pending).resolves.toEqual(seed[1]);
    httpTesting.verify();
  });

  it('resolves the task GET /api/tasks/:id serves', async () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(withFetch())] });
    const byId = TestBed.runInInjectionContext(tasks.byId.setup);

    await expect(byId.handler('2', ctx)).resolves.toEqual(seed[1]);
  });

  it('rejects with the 404 HttpErrorResponse the mocks send for an unknown id', async () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(withFetch())] });
    const byId = TestBed.runInInjectionContext(tasks.byId.setup);

    const failure = byId.handler('missing', ctx);

    await expect(failure).rejects.toBeInstanceOf(HttpErrorResponse);
    await expect(failure).rejects.toMatchObject({ status: 404 });
  });

  it('rejects with a SchemaValidationError when the API serves a task that breaks the schema', async () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const httpTesting = TestBed.inject(HttpTestingController);
    const byId = TestBed.runInInjectionContext(tasks.byId.setup);

    const failure = byId.handler('2', ctx);
    httpTesting.expectOne('/api/tasks/2').flush({ ...seed[1], status: 'archived' });

    await expect(failure).rejects.toBeInstanceOf(SchemaValidationError);
    await expect(failure).rejects.toMatchObject({ issues: [{ path: ['status'] }] });
    httpTesting.verify();
  });
});

describe('tasks.update', () => {
  it('requests PATCH /api/tasks/:id with the patch body through Angular HttpClient', async () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const httpTesting = TestBed.inject(HttpTestingController);
    const update = TestBed.runInInjectionContext(tasks.update.setup);

    const pending = update.handler({ id: '2', title: 'Renamed', status: 'done' }, ctx);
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

  it('rejects with the 404 HttpErrorResponse the mocks send for an unknown id', async () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(withFetch())] });
    const update = TestBed.runInInjectionContext(tasks.update.setup);

    const failure = update.handler({ id: 'missing', title: 'Nope' }, ctx);

    await expect(failure).rejects.toBeInstanceOf(HttpErrorResponse);
    await expect(failure).rejects.toMatchObject({ status: 404 });
  });

  it('invalidates both the task list tag and the updated task tag', () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const update = TestBed.runInInjectionContext(tasks.update.setup);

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
    const update = TestBed.runInInjectionContext(tasks.update.setup);

    const failure = update.handler({ id: '2', title: 'Renamed' }, ctx);
    httpTesting.expectOne('/api/tasks/2').flush({ ...seed[1], status: 'archived' });

    await expect(failure).rejects.toBeInstanceOf(SchemaValidationError);
    await expect(failure).rejects.toMatchObject({ issues: [{ path: ['status'] }] });
    httpTesting.verify();
  });
});
