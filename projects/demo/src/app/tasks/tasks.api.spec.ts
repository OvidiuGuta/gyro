import { HttpErrorResponse, provideHttpClient, withFetch } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { resetTaskStore, tasks as seed, type Task } from '@gyro/mocks';
import { injectGyro, injectMutation, injectQuery, SchemaValidationError } from 'ng-gyro';
import { GyroTestingController, provideGyroTesting, testDefinition } from 'ng-gyro/testing';
import { placeTask } from './place-task';
import { taskTags } from './task-tags';
import * as tasks from './tasks.api';

describe('tasks.list', () => {
  it.each([
    { status: undefined, url: '/api/tasks' },
    { status: 'open', url: '/api/tasks?status=open' },
  ] as const)('requests GET $url through Angular HttpClient', async ({ status, url }) => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const httpTesting = TestBed.inject(HttpTestingController);
    const list = testDefinition(tasks.list);

    const pending = list.run(status);
    const req = httpTesting.expectOne(url);
    expect(req.request.method).toBe('GET');
    req.flush(seed);

    await expect(pending).resolves.toEqual(seed);
    httpTesting.verify();
  });

  it.each([
    { status: undefined, served: seed },
    { status: 'open', served: [seed[1], seed[2]] },
    { status: 'done', served: [seed[0]] },
  ] as const)('resolves the tasks served for status "$status"', async ({ status, served }) => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(withFetch())] });
    const list = testDefinition(tasks.list);

    await expect(list.run(status)).resolves.toEqual(served);
  });

  it('is served in id order, which an edit does not change', async () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(withFetch())] });
    await testDefinition(tasks.update).run({ id: '2', status: 'done' });
    await testDefinition(tasks.update).run({ id: '1', title: 'Edited last' });

    const done = await testDefinition(tasks.list).run('done');

    expect(done.map(({ id }) => id)).toEqual(['1', '2']);
  });

  it.each([undefined, 'open', 'done'] as const)(
    'tags the "%s" list with taskTags.all()',
    (status) => {
      TestBed.configureTestingModule({
        providers: [provideHttpClient(), provideHttpClientTesting()],
      });

      expect(testDefinition(tasks.list).tags(status)).toEqual([taskTags.all()]);
    },
  );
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

describe('tasks.update on the cached lists', () => {
  type Status = Task['status'] | undefined;
  const [first, second, third] = seed;

  /** Caches the detail of task 2 and all three lists, and returns ways to edit it and read them. */
  function setup() {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideGyroTesting()] });
    const gyro = TestBed.inject(GyroTestingController);
    const { cache, update } = TestBed.runInInjectionContext(() => ({
      cache: injectGyro(),
      update: injectMutation(tasks.update),
    }));
    // A query ref, as only one shows the changes of a save that has not settled.
    const shown = (status: Status) =>
      TestBed.runInInjectionContext(() => injectQuery(tasks.list, () => status)).data();
    cache.setQueryData(tasks.byId, '2', second);
    cache.setQueryData(tasks.list, undefined, [...seed]);
    cache.setQueryData(tasks.list, 'open', [second, third]);
    cache.setQueryData(tasks.list, 'done', [first]);
    return { gyro, cache, update, shown };
  }

  it('moves the full task between the lists while a status save is pending, and back when it fails', async () => {
    const { gyro, update, shown } = setup();

    const saved = update.mutateAsync({ id: '2', status: 'done' });

    const done: Task = { ...second, status: 'done' };
    expect(shown('open')).toEqual([third]);
    expect(shown('done')).toEqual([first, done]);
    expect(shown(undefined)).toEqual([first, done, third]);

    gyro.expectOne(tasks.update).error(new Error('Server error'));
    await expect(saved).rejects.toThrow('Server error');
    expect(shown('open')).toEqual([second, third]);
    expect(shown('done')).toEqual([first]);
    expect(shown(undefined)).toEqual(seed);
  });

  it('moves the task from its cached detail when no unfiltered list is cached', () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideGyroTesting()] });
    const { cache, update, done } = TestBed.runInInjectionContext(() => ({
      cache: injectGyro(),
      update: injectMutation(tasks.update),
      done: injectQuery(tasks.list, () => 'done' as const),
    }));
    cache.setQueryData(tasks.byId, '2', second);
    cache.setQueryData(tasks.list, 'done', [first]);

    update.mutate({ id: '2', status: 'done' });

    expect(done.data()).toEqual([first, { ...second, status: 'done' }]);
  });

  it('renames the task only in the lists that hold it', () => {
    const { update, shown } = setup();

    update.mutate({ id: '2', title: 'Renamed' });

    const renamed: Task = { ...second, title: 'Renamed' };
    expect(shown('open')).toEqual([renamed, third]);
    expect(shown('done')).toEqual([first]);
    expect(shown(undefined)).toEqual([first, renamed, third]);
  });

  it('keeps a change pushed while the save is pending', () => {
    const { cache, update, shown } = setup();
    const pushed: Task = { ...second, title: 'Pushed', version: 2 };

    update.mutate({ id: '2', status: 'done' });
    cache.update(tasks.list, (list, status) => placeTask(list, pushed, status));

    expect(shown(undefined)).toEqual([first, { ...pushed, status: 'done' }, third]);
    expect(shown('open')).toEqual([third]);
  });

  it('does not bring a renamed task back into a list a push took it out of', () => {
    const { cache, update, shown } = setup();
    const pushed: Task = { ...second, status: 'done', version: 2 };

    update.mutate({ id: '2', title: 'Renamed' });
    cache.update(tasks.list, (list, status) => placeTask(list, pushed, status));

    expect(shown('open')).toEqual([third]);
    expect(shown('done')).toEqual([first, { ...pushed, title: 'Renamed' }]);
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
