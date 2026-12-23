import { HttpErrorResponse, provideHttpClient, withFetch } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { resetTaskStore, tasks as seed, type Task } from '@gyro/mocks';
import {
  injectGyro,
  injectMutation,
  injectPaginatedQuery,
  injectQuery,
  invalidationOnly,
  SchemaValidationError,
} from 'ng-gyro';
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

describe('tasks.page', () => {
  it('requests the tasks of a page by skip and take through Angular HttpClient', async () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const httpTesting = TestBed.inject(HttpTestingController);

    const pending = testDefinition(tasks.page).run(3);
    const req = httpTesting.expectOne('/api/tasks?skip=20&take=10');
    expect(req.request.method).toBe('GET');
    req.flush({ items: [seed[0]], total: 21 });

    await expect(pending).resolves.toEqual({ items: [seed[0]], total: 21 });
    httpTesting.verify();
  });

  it('resolves 10 tasks a page, newest first, with the full count', async () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(withFetch())] });
    await testDefinition(tasks.addTasks).run({ count: 20 });
    const page = testDefinition(tasks.page);
    const idsOn = async (number: number) => (await page.run(number)).items.map(({ id }) => id);

    expect(await idsOn(1)).toEqual(['23', '22', '21', '20', '19', '18', '17', '16', '15', '14']);
    expect(await idsOn(3)).toEqual(['3', '2', '1']);
    expect((await page.run(1)).total).toBe(23);
  });

  it('carries the tag of all tasks as invalidation only', () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });

    expect(testDefinition(tasks.page).tags(1)).toEqual([invalidationOnly(taskTags.all())]);
  });
});

describe('tasks.feed', () => {
  it('requests 20 tasks a page by skip and take, through Angular HttpClient, until a short page', async () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const httpTesting = TestBed.inject(HttpTestingController);
    const feed = testDefinition(tasks.feed);
    const fullPage = { items: Array.from({ length: 20 }, () => seed[0]), total: 21 };
    const lastPage = { items: [seed[1]], total: 21 };

    const first = feed.run();
    httpTesting.expectOne('/api/tasks?skip=0&take=20').flush(fullPage);
    await expect(first).resolves.toEqual(fullPage);
    expect(feed.items(fullPage)).toEqual(fullPage.items);
    const page = { skip: 20, take: 20 };
    expect(feed.nextPage(fullPage, { skip: 0, take: 20 })).toEqual(page);

    const second = feed.run(undefined, { page });
    httpTesting.expectOne('/api/tasks?skip=20&take=20').flush(lastPage);
    await expect(second).resolves.toEqual(lastPage);
    expect(feed.nextPage(lastPage, page)).toBeUndefined();
    httpTesting.verify();
  });

  it('carries the tag of all tasks', () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });

    expect(testDefinition(tasks.feed).tags()).toEqual([taskTags.all()]);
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

describe('task saves on the cached lists', () => {
  type Status = Task['status'] | undefined;
  const [first, second, third] = seed;

  /** Caches the detail of task 2 and all three lists, and returns the saves and ways to read them. */
  function setup() {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideGyroTesting()] });
    const gyro = TestBed.inject(GyroTestingController);
    const { cache, update, create, remove } = TestBed.runInInjectionContext(() => ({
      cache: injectGyro(),
      update: injectMutation(tasks.update),
      create: injectMutation(tasks.create),
      remove: injectMutation(tasks.remove),
    }));
    // A query ref, as only one shows the changes of a save that has not settled.
    const shown = (status: Status) =>
      TestBed.runInInjectionContext(() => injectQuery(tasks.list, () => status)).data();
    cache.setQueryData(tasks.byId, '2', second);
    cache.setQueryData(tasks.list, undefined, [...seed]);
    cache.setQueryData(tasks.list, 'open', [second, third]);
    cache.setQueryData(tasks.list, 'done', [first]);
    return { gyro, cache, update, create, remove, shown };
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

  it('adds a new task last to the full and the open list while it is saved, and drops it when it fails', async () => {
    const { gyro, create, shown } = setup();

    const saved = create.mutateAsync({ title: 'Created' });

    const added = expect.objectContaining({ title: 'Created', status: 'open' });
    expect(shown(undefined)).toEqual([...seed, added]);
    expect(shown('open')).toEqual([second, third, added]);
    expect(shown('done')).toEqual([first]);

    gyro.expectOne(tasks.create, { title: 'Created' }).error(new Error('Server error'));
    await expect(saved).rejects.toThrow('Server error');
    expect(shown(undefined)).toEqual(seed);
    expect(shown('open')).toEqual([second, third]);
  });

  it('keeps one new task per create, each with an id that holds when newer data arrives', () => {
    const { cache, create, shown } = setup();
    create.mutate({ title: 'Same title' });
    create.mutate({ title: 'Same title' });
    const waiting = shown(undefined)?.slice(seed.length);
    expect(new Set(waiting?.map(({ id }) => id)).size).toBe(2);

    cache.update(tasks.list, (list, status) =>
      placeTask(list, { ...second, title: 'Pushed' }, status),
    );

    expect(shown(undefined)?.slice(seed.length)).toEqual(waiting);
  });

  it('takes a deleted task out of every list while it is saved, and puts it back in its place when it fails', async () => {
    const { gyro, remove, shown } = setup();

    const saved = remove.mutateAsync('2');

    expect(shown(undefined)).toEqual([first, third]);
    expect(shown('open')).toEqual([third]);
    expect(shown('done')).toEqual([first]);

    gyro.expectOne(tasks.remove, '2').error(new Error('Server error'));
    await expect(saved).rejects.toThrow('Server error');
    expect(shown(undefined)).toEqual(seed);
    expect(shown('open')).toEqual([second, third]);
  });
});

describe('task saves on the feed and the table', () => {
  const [first, second, third] = seed;
  const newestFirst = [third, second, first];
  const older: Task = { ...first, id: '0', title: 'On the next table page' };
  const FEED = '/api/tasks?skip=0&take=20';
  const tableUrl = (page: number) => `/api/tasks?skip=${(page - 1) * 10}&take=10`;

  /** Prepares the saves, and ways to open the feed and pages of the table and answer their requests. */
  function setup() {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const http = TestBed.inject(HttpTestingController);
    const settle = () => new Promise((resolve) => setTimeout(resolve));
    const inContext = <T>(inject: () => T) => {
      const ref = TestBed.runInInjectionContext(inject);
      TestBed.tick();
      return ref;
    };
    return {
      http,
      settle,
      openFeed: () => inContext(() => injectPaginatedQuery(tasks.feed)),
      openTable: (page: number) => inContext(() => injectQuery(tasks.page, () => page)),
      ...inContext(() => ({
        update: injectMutation(tasks.update),
        create: injectMutation(tasks.create),
        remove: injectMutation(tasks.remove),
      })),
      async answer(url: string, items: readonly Task[]) {
        http.expectOne(url).flush({ items, total: 11 });
        await settle();
      },
    };
  }

  /** `setup`, with the feed and the table's first two pages loaded. */
  async function setupLoaded() {
    const views = setup();
    const feed = views.openFeed();
    const table = views.openTable(1);
    const nextTablePage = views.openTable(2);
    await views.answer(FEED, newestFirst);
    await views.answer(tableUrl(1), newestFirst);
    await views.answer(tableUrl(2), [older]);
    return { ...views, feed, table, nextTablePage };
  }

  const serverError = { status: 500, statusText: 'Server Error' };

  it('edits the task in its place in both while it is saved, and undoes that when it fails', async () => {
    const { http, settle, update, feed, table } = await setupLoaded();

    update.mutate({ id: '2', title: 'Renamed', status: 'done' });

    const edited = [third, { ...second, title: 'Renamed', status: 'done' }, first];
    expect(feed.data()).toEqual(edited);
    expect(table.data()).toEqual({ items: edited, total: 11 });

    http.expectOne('/api/tasks/2').flush(null, serverError);
    await settle();
    expect(feed.data()).toEqual(newestFirst);
    expect(table.data()).toEqual({ items: newestFirst, total: 11 });
  });

  it('shows the edit in a feed and a table first opened while it is saved', async () => {
    const { http, update, openFeed, openTable, answer } = setup();
    update.mutate({ id: '2', title: 'Renamed' });

    const [feed, table] = [openFeed(), openTable(1)];
    await answer(FEED, newestFirst);
    await answer(tableUrl(1), newestFirst);

    const edited = [third, { ...second, title: 'Renamed' }, first];
    expect(feed.data()).toEqual(edited);
    expect(table.data()?.items).toEqual(edited);
    http.expectOne({ method: 'PATCH', url: '/api/tasks/2' });
  });

  it('takes a deleted task out of both while it is saved, and puts it back in its place when it fails', async () => {
    const { http, settle, remove, feed, table } = await setupLoaded();

    remove.mutate('2');

    expect(feed.data()).toEqual([third, first]);
    expect(table.data()).toEqual({ items: [third, first], total: 11 });

    http.expectOne('/api/tasks/2').flush(null, serverError);
    await settle();
    expect(feed.data()).toEqual(newestFirst);
    expect(table.data()?.items).toEqual(newestFirst);
  });

  it('leaves a table page without the task exactly as it was, and requests it no more after a failed save', async () => {
    const { http, settle, update, remove, nextTablePage } = await setupLoaded();
    const before = nextTablePage.data();

    update.mutate({ id: '2', title: 'Renamed' });
    remove.mutate('3');
    expect(nextTablePage.data()).toBe(before);

    http.expectOne('/api/tasks/2').flush(null, serverError);
    http.expectOne('/api/tasks/3').flush(null, serverError);
    await settle();
    http.expectOne(tableUrl(1));
    http.expectNone(tableUrl(2));
  });

  it('adds a new task to the top of the feed while it is saved, and drops it when it fails', async () => {
    const { http, settle, create, feed, table } = await setupLoaded();
    const titles = () => feed.data()?.map(({ title }) => title);
    const loaded = newestFirst.map(({ title }) => title);

    create.mutate({ title: 'A' });
    create.mutate({ title: 'B' });
    expect(titles()).toEqual(['B', 'A', ...loaded]);
    expect(table.data()?.items).toEqual(newestFirst);

    http.match({ method: 'POST', url: '/api/tasks' })[1].flush(null, serverError);
    await settle();
    expect(titles()).toEqual(['A', ...loaded]);
  });

  it('brings a saved new task to the table with the refetch', async () => {
    const { http, settle, answer, create, table } = await setupLoaded();
    const created: Task = { ...third, id: '4', title: 'Created' };

    create.mutate({ title: 'Created' });
    http.expectOne({ method: 'POST', url: '/api/tasks' }).flush(created);
    await settle();
    await answer(tableUrl(1), [created, ...newestFirst]);

    expect(table.data()?.items).toEqual([created, ...newestFirst]);
  });
});

describe('tasks.create', () => {
  it('requests POST /api/tasks with the title through Angular HttpClient', async () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const httpTesting = TestBed.inject(HttpTestingController);

    const pending = testDefinition(tasks.create).run({ title: 'Created' });
    const req = httpTesting.expectOne('/api/tasks');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ title: 'Created' });
    const created: Task = { ...seed[1], id: '4', title: 'Created' };
    req.flush(created);

    await expect(pending).resolves.toEqual(created);
    httpTesting.verify();
  });

  it('resolves the open task the mocks add at the end of the list', async () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(withFetch())] });

    const created = await testDefinition(tasks.create).run({ title: 'Created' });

    expect(created).toMatchObject({ id: '4', title: 'Created', status: 'open', version: 1 });
    await expect(testDefinition(tasks.list).run(undefined)).resolves.toEqual([...seed, created]);
  });

  it('invalidates the task lists', () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });

    expect(testDefinition(tasks.create).invalidates({ title: 'Created' }, seed[1])).toEqual([
      taskTags.all(),
    ]);
  });
});

describe('tasks.remove', () => {
  it('requests DELETE /api/tasks/:id through Angular HttpClient', async () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const httpTesting = TestBed.inject(HttpTestingController);

    const pending = testDefinition(tasks.remove).run('2');
    const req = httpTesting.expectOne('/api/tasks/2');
    expect(req.request.method).toBe('DELETE');
    req.flush(null, { status: 204, statusText: 'No Content' });

    await expect(pending).resolves.toBeNull();
    httpTesting.verify();
  });

  it('takes the task out of the mocks, which answer 404 when it is already gone', async () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(withFetch())] });
    const remove = testDefinition(tasks.remove);

    await remove.run('2');

    await expect(testDefinition(tasks.list).run(undefined)).resolves.toEqual([seed[0], seed[2]]);
    await expect(remove.run('2')).rejects.toMatchObject({ status: 404 });
  });

  it('invalidates the task lists and the deleted task', () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });

    expect(testDefinition(tasks.remove).invalidates('2', null)).toEqual([
      taskTags.all(),
      taskTags.byId('2'),
    ]);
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

describe('tasks.addTasks', () => {
  it('adds as many tasks as asked to the list the mocks serve', async () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(withFetch())] });

    await testDefinition(tasks.addTasks).run({ count: 100 });

    const all = await testDefinition(tasks.list).run(undefined);
    expect(all.slice(0, seed.length)).toEqual(seed);
    expect(all).toHaveLength(seed.length + 100);
  });

  it('invalidates the task lists', () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });

    expect(testDefinition(tasks.addTasks).invalidates({ count: 100 }, null)).toEqual([
      taskTags.all(),
    ]);
  });
});

describe('tasks.setSlowPages', () => {
  it('posts the wanted setting to /api/sim/slow-pages and resolves the one in force', async () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const httpTesting = TestBed.inject(HttpTestingController);

    const pending = testDefinition(tasks.setSlowPages).run({ enabled: true });
    const req = httpTesting.expectOne('/api/sim/slow-pages');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ enabled: true });
    req.flush({ enabled: true });

    await expect(pending).resolves.toEqual({ enabled: true });
    httpTesting.verify();
  });
});

describe('tasks.failNextPage', () => {
  it('posts to /api/sim/fail-next-page', async () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const httpTesting = TestBed.inject(HttpTestingController);

    const pending = testDefinition(tasks.failNextPage).run();
    const req = httpTesting.expectOne('/api/sim/fail-next-page');
    expect(req.request.method).toBe('POST');
    req.flush(null, { status: 204, statusText: 'No Content' });

    await expect(pending).resolves.toBeNull();
    httpTesting.verify();
  });
});
