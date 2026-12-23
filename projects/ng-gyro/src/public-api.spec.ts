import {
  HttpClient,
  HttpErrorResponse,
  type HttpInterceptorFn,
  provideHttpClient,
  withFetch,
  withInterceptors,
} from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import {
  Component,
  inject,
  Injectable,
  PLATFORM_ID,
  signal,
  type Signal,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { tasks as seed, type Task, type TaskPatch } from '@gyro/mocks';
import { type } from 'arktype';
import { controlledSubscribable, deferred, syncSubscribable } from './lib/spec-helpers';
import {
  defineAction,
  defineChannel,
  defineMutation,
  defineQuery,
  defineTag,
  injectAction,
  injectGyro,
  injectMutation,
  injectQuery,
  provideGyro,
  SchemaValidationError,
  SKIP,
  type ChannelControls,
  type ChannelDefinition,
  type ChannelEventContext,
  type GyroHandle,
  type QueryDataUpdater,
} from './public-api';

// The leaf's seam: definitions written as an app writes them, read and mutated through the
// public entry point, against `@gyro/mocks` served by `msw/node`, counting the requests sent.

/**
 * An app's way to its backend, injected by the definitions' Setup Factories. It records every URL
 * it requests: a spy on the global `fetch` breaks MSW's interception of a request carrying a signal.
 */
@Injectable({ providedIn: 'root' })
class Api {
  readonly sent: string[] = [];

  async get(path: string, signal: AbortSignal): Promise<unknown> {
    this.sent.push(`/api${path}`);
    const response = await fetch(`/api${path}`, { signal });
    if (!response.ok) throw new Error(`GET /api${path} failed with ${response.status}`);
    return response.json();
  }

  async patch(path: string, body: unknown, signal: AbortSignal): Promise<unknown> {
    this.sent.push(`PATCH /api${path}`);
    const response = await fetch(`/api${path}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    });
    if (!response.ok) throw new Error(`PATCH /api${path} failed with ${response.status}`);
    return response.json();
  }
}

const taskTags = { all: defineTag('tasks'), byId: defineTag((id: string) => `task:${id}`) };
const TaskSchema = type({
  id: 'string',
  title: 'string',
  status: "'open' | 'done'",
  updatedAt: 'string',
  version: 'number',
});

const list = defineQuery(() => {
  const api = inject(Api);
  return {
    handler: (_args, { signal }) => api.get('/tasks', signal),
    tags: [taskTags.all()],
    schema: TaskSchema.array(),
  };
});

const byId = defineQuery(() => {
  const api = inject(Api);
  return {
    handler: (id: string, { signal }) => api.get(`/tasks/${id}`, signal),
    tags: (id) => [taskTags.byId(id)],
    schema: TaskSchema,
  };
});

interface UpdateTaskArgs extends TaskPatch {
  id: string;
}

const update = defineMutation(() => {
  const api = inject(Api);
  return {
    handler: ({ id, ...patch }: UpdateTaskArgs, { signal }) => api.patch(`/tasks/${id}`, patch, signal),
    invalidates: (_args, task) => [taskTags.all(), taskTags.byId(task.id)],
    schema: TaskSchema,
  };
});

const exportTasks = defineAction(() => {
  const api = inject(Api);
  return {
    handler: (_args, { signal }) => api.get('/tasks', signal),
    schema: TaskSchema.array(),
  };
});

@Component({ selector: 'lib-list-page', template: '' })
class ListPage {
  readonly tasks = injectQuery(list);
}

/** Mounts a component reading `byId` with args from a signal the test sets. */
function mountTask(initial: string | typeof SKIP) {
  const id = signal(initial);
  @Component({ selector: 'lib-task-page', template: '' })
  class TaskPage {
    readonly task = injectQuery(byId, id);
  }
  const fixture = TestBed.createComponent(TaskPage);
  fixture.detectChanges();
  const show = (next: string | typeof SKIP) => {
    id.set(next);
    fixture.detectChanges();
  };
  return { fixture, ref: fixture.componentInstance.task, show };
}

describe('queries at the public API, against the mock backend', () => {
  /** How many requests went out for `url` from this test's root injector. */
  const requests = (url: string) => TestBed.inject(Api).sent.filter((sent) => sent === url).length;

  it('shares one entry and one request between components reading the same data, and a remount fetches nothing', async () => {
    const page = TestBed.createComponent(ListPage);
    page.detectChanges();
    const first = mountTask('2');
    const second = mountTask('2');

    await vi.waitFor(() => expect(second.ref.data()).toEqual(seed[1]));
    await vi.waitFor(() => expect(page.componentInstance.tasks.data()).toEqual(seed));
    expect(first.ref.data()).toEqual(seed[1]);
    expectTypeOf(first.ref.data).toEqualTypeOf<Signal<typeof TaskSchema.infer | undefined>>();
    page.destroy();
    first.fixture.destroy();
    second.fixture.destroy();

    const remounted = mountTask('2');
    const listAgain = TestBed.createComponent(ListPage);
    listAgain.detectChanges();

    expect(remounted.ref.data()).toEqual(seed[1]);
    expect(listAgain.componentInstance.tasks.status()).toBe('success');
    expect(requests('/api/tasks')).toBe(1);
    expect(requests('/api/tasks/2')).toBe(1);
  });

  it('follows its args from SKIP to task to task, resetting to loading and showing a visited task at once', async () => {
    const { ref, show } = mountTask(SKIP);
    expect(ref.status()).toBe('idle');

    show('1');
    await vi.waitFor(() => expect(ref.data()).toEqual(seed[0]));
    show('2');
    expect([ref.data(), ref.isLoading()]).toEqual([undefined, true]);
    await vi.waitFor(() => expect(ref.data()).toEqual(seed[1]));
    show('1');

    expect([ref.data(), ref.isFetching()]).toEqual([seed[0], false]);
    expect(requests('/api/tasks/1')).toBe(1);
    expect(requests('/api/tasks/2')).toBe(1);
  });

  it('shows a failing request as the error, sends it once, and sends it again on the next subscribe', async () => {
    const first = mountTask('missing');
    await vi.waitFor(() => expect(first.ref.status()).toBe('error'));
    expect(first.ref.error()).toEqual(new Error('GET /api/tasks/missing failed with 404'));
    await new Promise((settled) => setTimeout(settled));
    expect(requests('/api/tasks/missing')).toBe(1);
    first.fixture.destroy();

    const { ref } = mountTask('missing');

    expect(ref.isFetching()).toBe(true);
    await vi.waitFor(() => expect(ref.status()).toBe('error'));
    expect(requests('/api/tasks/missing')).toBe(2);
  });
});

@Component({ selector: 'lib-edit-page', template: '' })
class EditPage {
  readonly update = injectMutation(update);
  readonly exportTasks = injectAction(exportTasks);
  readonly gyro = injectGyro();
}

describe('mutations, actions, invalidation and reset at the public API, against the mock backend', () => {
  const requests = (entry: string) =>
    TestBed.inject(Api).sent.filter((sent) => sent === entry).length;

  it('patches a task through MSW, refreshes subscribed queries live, and marks unsubscribed entries stale until remount', async () => {
    const listPage = TestBed.createComponent(ListPage);
    listPage.detectChanges();
    const detail = mountTask('2');
    const editor = TestBed.createComponent(EditPage);
    editor.detectChanges();

    await vi.waitFor(() => expect(listPage.componentInstance.tasks.data()).toEqual(seed));
    await vi.waitFor(() => expect(detail.ref.data()).toEqual(seed[1]));

    // Unsubscribe the list query so it is cached off-screen when the mutation runs.
    listPage.destroy();

    const mut = editor.componentInstance.update;
    expectTypeOf(mut.mutate).toEqualTypeOf<(args: UpdateTaskArgs) => void>();
    expectTypeOf(mut.mutateAsync).toEqualTypeOf<
      (args: UpdateTaskArgs) => Promise<typeof TaskSchema.infer>
    >();
    expectTypeOf(mut.lastResult).toEqualTypeOf<Signal<typeof TaskSchema.infer | undefined>>();

    const updated = await mut.mutateAsync({ id: '2', title: 'Renamed via API', status: 'done' });
    expect(updated.title).toBe('Renamed via API');
    expect(updated.status).toBe('done');
    expect(updated.version).toBe(seed[1].version + 1);
    expect(mut.isPending()).toBe(false);
    expect(mut.lastResult()).toEqual(updated);

    // Subscribed detail query refreshes live; unsubscribed list query does not fetch in the background.
    await vi.waitFor(() => expect(detail.ref.data()).toEqual(updated));
    expect(requests('PATCH /api/tasks/2')).toBe(1);
    expect(requests('/api/tasks/2')).toBe(2);
    expect(requests('/api/tasks')).toBe(1);

    // Remounting the stale list refetches while keeping prior data visible (`isLoading: false`).
    const listAgain = TestBed.createComponent(ListPage);
    listAgain.detectChanges();
    expect(listAgain.componentInstance.tasks.data()).toEqual(seed);
    expect(listAgain.componentInstance.tasks.isFetching()).toBe(true);
    expect(listAgain.componentInstance.tasks.isLoading()).toBe(false);
    await vi.waitFor(() =>
      expect(listAgain.componentInstance.tasks.data()?.[1]).toEqual(updated),
    );
    expect(requests('/api/tasks')).toBe(2);
  });

  it('never invalidates tags when a mutation fails against MSW', async () => {
    const listPage = TestBed.createComponent(ListPage);
    listPage.detectChanges();
    const editor = TestBed.createComponent(EditPage);
    editor.detectChanges();
    await vi.waitFor(() => expect(listPage.componentInstance.tasks.data()).toEqual(seed));

    const mut = editor.componentInstance.update;
    await expect(mut.mutateAsync({ id: 'missing', title: 'Nope' })).rejects.toThrow(
      'PATCH /api/tasks/missing failed with 404',
    );
    expect(mut.status()).toBe('error');
    expect(requests('/api/tasks')).toBe(1);
  });

  it('runs a one-off action against MSW with schema validation without touching cached queries', async () => {
    const listPage = TestBed.createComponent(ListPage);
    listPage.detectChanges();
    const editor = TestBed.createComponent(EditPage);
    editor.detectChanges();
    await vi.waitFor(() => expect(listPage.componentInstance.tasks.data()).toEqual(seed));

    const action = editor.componentInstance.exportTasks;
    expectTypeOf(action.run).toEqualTypeOf<() => void>();
    expectTypeOf(action.runAsync).toEqualTypeOf<() => Promise<(typeof TaskSchema.infer)[]>>();

    const exported = await action.runAsync();
    expect(exported).toEqual(seed);
    expect(action.status()).toBe('success');
    expect(action.lastResult()).toEqual(seed);
    expect(listPage.componentInstance.tasks.isFetching()).toBe(false);
    // One GET from the initial query, one GET from the action itself — no query refetch.
    expect(requests('/api/tasks')).toBe(2);
  });

  it('supports imperative ref.invalidate(), gyro.invalidate(), and gyro.reset() recovery against MSW', async () => {
    const listPage = TestBed.createComponent(ListPage);
    listPage.detectChanges();
    const detail = mountTask('1');
    const editor = TestBed.createComponent(EditPage);
    editor.detectChanges();

    await vi.waitFor(() => expect(listPage.componentInstance.tasks.data()).toEqual(seed));
    await vi.waitFor(() => expect(detail.ref.data()).toEqual(seed[0]));

    detail.ref.invalidate();
    await vi.waitFor(() => expect(requests('/api/tasks/1')).toBe(2));
    await vi.waitFor(() => expect(detail.ref.isFetching()).toBe(false));

    editor.componentInstance.gyro.invalidate(taskTags.all());
    await vi.waitFor(() => expect(requests('/api/tasks')).toBe(2));
    await vi.waitFor(() => expect(listPage.componentInstance.tasks.isFetching()).toBe(false));

    editor.componentInstance.gyro.reset();
    expect(listPage.componentInstance.tasks.status()).toBe('idle');
    expect(listPage.componentInstance.tasks.data()).toBeUndefined();
    expect(detail.ref.status()).toBe('idle');
    expect(detail.ref.data()).toBeUndefined();
    expect(requests('/api/tasks')).toBe(2);
    expect(requests('/api/tasks/1')).toBe(2);

    detail.ref.invalidate();
    await vi.waitFor(() => expect(detail.ref.data()).toEqual(seed[0]));
    expect(requests('/api/tasks/1')).toBe(3);
  });
});

describe('Subscribable handlers at the public API', () => {
  it('resolves on the first next emission, immediately unsubscribes, and infers types across query, mutation and action', async () => {
    const queryCtrl = controlledSubscribable<readonly Task[]>();
    const mutationCtrl = controlledSubscribable<Task>();
    const actionCtrl = controlledSubscribable<number>();

    const listSub = defineQuery({ handler: () => queryCtrl.subscribable });
    const renameSub = defineMutation({
      handler: (_args: { id: string; title: string }) => mutationCtrl.subscribable,
    });
    const countSub = defineAction({ handler: () => actionCtrl.subscribable });

    @Component({ selector: 'lib-subscribable-host', template: '' })
    class SubscribableHost {
      readonly tasks = injectQuery(listSub);
      readonly rename = injectMutation(renameSub);
      readonly count = injectAction(countSub);
    }

    const fixture = TestBed.createComponent(SubscribableHost);
    fixture.detectChanges();
    const { tasks, rename, count } = fixture.componentInstance;

    expectTypeOf(tasks.data).toEqualTypeOf<Signal<readonly Task[] | undefined>>();
    expectTypeOf(rename.mutateAsync).toEqualTypeOf<
      (args: { id: string; title: string }) => Promise<Task>
    >();
    expectTypeOf(count.runAsync).toEqualTypeOf<() => Promise<number>>();

    // Query: resolves on first emission, unsubscribes immediately, ignores subsequent emissions.
    expect(queryCtrl.subscribe).toHaveBeenCalledTimes(1);
    queryCtrl.next(seed);
    await vi.waitFor(() => expect(tasks.status()).toBe('success'));
    expect(tasks.data()).toEqual(seed);
    expect(queryCtrl.unsubscribe).toHaveBeenCalledTimes(1);
    queryCtrl.next([]);
    await Promise.resolve();
    expect(tasks.data()).toEqual(seed);

    // Mutation: resolves on first emission and unsubscribes immediately.
    const updated: Task = { ...seed[0], title: 'Renamed via Subscribable' };
    const mutPromise = rename.mutateAsync({ id: '1', title: updated.title });
    mutationCtrl.next(updated);
    mutationCtrl.next({ ...updated, title: 'Ignored second emission' });
    await expect(mutPromise).resolves.toEqual(updated);
    expect(mutationCtrl.unsubscribe).toHaveBeenCalledTimes(1);

    // Action: resolves on first emission and unsubscribes immediately.
    const actPromise = count.runAsync();
    actionCtrl.next(42);
    actionCtrl.next(99);
    await expect(actPromise).resolves.toBe(42);
    expect(actionCtrl.unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('resolves cleanly and unsubscribes when a Subscribable emits synchronously inside subscribe()', async () => {
    const qSrc = syncSubscribable(seed[0]);
    const mSrc = syncSubscribable(seed[1]);
    const aSrc = syncSubscribable('done');

    const qDef = defineQuery({ handler: () => qSrc.subscribable });
    const mDef = defineMutation({ handler: () => mSrc.subscribable });
    const aDef = defineAction({ handler: () => aSrc.subscribable });

    @Component({ selector: 'lib-sync-subscribable-host', template: '' })
    class SyncHost {
      readonly q = injectQuery(qDef);
      readonly m = injectMutation(mDef);
      readonly a = injectAction(aDef);
    }

    const fixture = TestBed.createComponent(SyncHost);
    fixture.detectChanges();
    const { q, m, a } = fixture.componentInstance;

    await vi.waitFor(() => expect(q.status()).toBe('success'));
    expect(q.data()).toEqual(seed[0]);
    expect(qSrc.unsubscribe).toHaveBeenCalledTimes(1);

    await expect(m.mutateAsync()).resolves.toEqual(seed[1]);
    expect(mSrc.unsubscribe).toHaveBeenCalledTimes(1);

    await expect(a.runAsync()).resolves.toBe('done');
    expect(aSrc.unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('rejects with Error on empty completion and propagates exact errors untouched across query, mutation and action', async () => {
    const invalidates = vi.fn(() => [taskTags.all()]);
    const emptyQ = controlledSubscribable<Task>();
    const emptyM = controlledSubscribable<Task>();
    const emptyA = controlledSubscribable<Task>();
    const errQ = controlledSubscribable<Task>();
    const errM = controlledSubscribable<Task>();
    const errA = controlledSubscribable<Task>();

    const emptyQDef = defineQuery({ handler: () => emptyQ.subscribable });
    const emptyMDef = defineMutation({ handler: () => emptyM.subscribable, invalidates });
    const emptyADef = defineAction({ handler: () => emptyA.subscribable });
    const errQDef = defineQuery({ handler: () => errQ.subscribable });
    const errMDef = defineMutation({ handler: () => errM.subscribable, invalidates });
    const errADef = defineAction({ handler: () => errA.subscribable });

    @Component({ selector: 'lib-subscribable-error-host', template: '' })
    class ErrorHost {
      readonly eq = injectQuery(emptyQDef);
      readonly em = injectMutation(emptyMDef);
      readonly ea = injectAction(emptyADef);
      readonly fq = injectQuery(errQDef);
      readonly fm = injectMutation(errMDef);
      readonly fa = injectAction(errADef);
    }

    const fixture = TestBed.createComponent(ErrorHost);
    fixture.detectChanges();
    const host = fixture.componentInstance;

    emptyQ.complete();
    await vi.waitFor(() => expect(host.eq.status()).toBe('error'));
    expect(host.eq.error()).toBeInstanceOf(Error);

    const emPromise = host.em.mutateAsync();
    emptyM.complete();
    await expect(emPromise).rejects.toBeInstanceOf(Error);

    const eaPromise = host.ea.runAsync();
    emptyA.complete();
    await expect(eaPromise).rejects.toBeInstanceOf(Error);

    const exactError = { code: 'E_UPSTREAM', status: 503 };
    errQ.error(exactError);
    await vi.waitFor(() => expect(host.fq.status()).toBe('error'));
    expect(host.fq.error()).toBe(exactError);

    const fmPromise = host.fm.mutateAsync();
    errM.error(exactError);
    await expect(fmPromise).rejects.toBe(exactError);
    expect(host.fm.error()).toBe(exactError);

    const faPromise = host.fa.runAsync();
    errA.error(exactError);
    await expect(faPromise).rejects.toBe(exactError);
    expect(host.fa.error()).toBe(exactError);
    expect(invalidates).not.toHaveBeenCalled();
  });

  it('validates Subscribable emissions through Standard Schema and surfaces SchemaValidationError on invalid payloads', async () => {
    const goodCtrl = controlledSubscribable<unknown>();
    const badCtrl = controlledSubscribable<unknown>();

    const goodQuery = defineQuery({ handler: () => goodCtrl.subscribable, schema: TaskSchema });
    const badQuery = defineQuery({ handler: () => badCtrl.subscribable, schema: TaskSchema });

    @Component({ selector: 'lib-subscribable-schema-host', template: '' })
    class SchemaHost {
      readonly good = injectQuery(goodQuery);
      readonly bad = injectQuery(badQuery);
    }

    const fixture = TestBed.createComponent(SchemaHost);
    fixture.detectChanges();
    const { good, bad } = fixture.componentInstance;

    expectTypeOf(good.data).toEqualTypeOf<Signal<typeof TaskSchema.infer | undefined>>();

    goodCtrl.next(seed[0]);
    await vi.waitFor(() => expect(good.status()).toBe('success'));
    expect(good.data()).toEqual(seed[0]);

    badCtrl.next({ id: 42 });
    await vi.waitFor(() => expect(bad.status()).toBe('error'));
    expect(bad.error()).toBeInstanceOf(SchemaValidationError);
  });

  it('unsubscribes in-flight Subscribables on gyro.reset() and skips subscribe() when ctx.signal is already aborted', async () => {
    const qInFlight = controlledSubscribable<Task[]>();
    const mInFlight = controlledSubscribable<Task>();
    const aInFlight = controlledSubscribable<Task>();
    const skippedQ = controlledSubscribable<Task[]>();
    const skippedM = controlledSubscribable<Task>();
    const skippedA = controlledSubscribable<Task>();

    const qDef = defineQuery({ handler: () => qInFlight.subscribable });
    const mDef = defineMutation({ handler: () => mInFlight.subscribable });
    const aDef = defineAction({ handler: () => aInFlight.subscribable });

    const skippedQDef = defineQuery(() => {
      const gyro = injectGyro();
      return {
        handler: () => {
          gyro.reset();
          return skippedQ.subscribable;
        },
      };
    });
    const skippedMDef = defineMutation(() => {
      const gyro = injectGyro();
      return {
        handler: () => {
          gyro.reset();
          return skippedM.subscribable;
        },
      };
    });
    const skippedADef = defineAction(() => {
      const gyro = injectGyro();
      return {
        handler: () => {
          gyro.reset();
          return skippedA.subscribable;
        },
      };
    });

    @Component({ selector: 'lib-abort-host', template: '' })
    class AbortHost {
      readonly q = injectQuery(qDef);
      readonly m = injectMutation(mDef);
      readonly a = injectAction(aDef);
      readonly sm = injectMutation(skippedMDef);
      readonly sa = injectAction(skippedADef);
      readonly gyro = injectGyro();
    }

    const fixture = TestBed.createComponent(AbortHost);
    fixture.detectChanges();
    const host = fixture.componentInstance;

    const mPending = host.m.mutateAsync();
    const aPending = host.a.runAsync();

    expect(qInFlight.subscribe).toHaveBeenCalledTimes(1);
    expect(mInFlight.subscribe).toHaveBeenCalledTimes(1);
    expect(aInFlight.subscribe).toHaveBeenCalledTimes(1);

    host.gyro.reset();

    expect(qInFlight.unsubscribe).toHaveBeenCalledTimes(1);
    expect(mInFlight.unsubscribe).toHaveBeenCalledTimes(1);
    expect(aInFlight.unsubscribe).toHaveBeenCalledTimes(1);
    await expect(mPending).rejects.toThrow();
    await expect(aPending).rejects.toThrow();

    @Component({ selector: 'lib-skipped-query-host', template: '' })
    class SkippedQueryHost {
      readonly sq = injectQuery(skippedQDef);
    }

    const skippedFixture = TestBed.createComponent(SkippedQueryHost);
    skippedFixture.detectChanges();
    await Promise.resolve();
    expect(skippedQ.subscribe).not.toHaveBeenCalled();
    expect(skippedFixture.componentInstance.sq.status()).toBe('idle');

    await expect(host.sm.mutateAsync()).rejects.toThrow();
    expect(skippedM.subscribe).not.toHaveBeenCalled();

    await expect(host.sa.runAsync()).rejects.toThrow();
    expect(skippedA.subscribe).not.toHaveBeenCalled();
  });
});

describe('Angular HttpClient handlers at the public API', () => {
  const httpList = defineQuery(() => {
    const http = inject(HttpClient);
    return {
      handler: () => http.get<Task[]>('/api/tasks'),
      tags: [taskTags.all()],
    };
  });

  const httpById = defineQuery(() => {
    const http = inject(HttpClient);
    return {
      handler: (id: string) => http.get(`/api/tasks/${id}`),
      tags: (id) => [taskTags.byId(id)],
      schema: TaskSchema,
    };
  });

  const httpUpdate = defineMutation(() => {
    const http = inject(HttpClient);
    return {
      handler: ({ id, ...patch }: UpdateTaskArgs) => http.patch(`/api/tasks/${id}`, patch),
      invalidates: (_args, task) => [taskTags.all(), taskTags.byId(task.id)],
      schema: TaskSchema,
    };
  });

  const httpExport = defineAction(() => {
    const http = inject(HttpClient);
    return {
      handler: () => http.get<Task[]>('/api/tasks'),
    };
  });

  it('fetches, validates, mutates, invalidates and runs actions with provideHttpClient(withFetch()) against MSW', async () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(withFetch())] });

    const taskId = signal('2');
    @Component({ selector: 'lib-http-msw-host', template: '' })
    class HttpMswHost {
      readonly list = injectQuery(httpList);
      readonly detail = injectQuery(httpById, taskId);
      readonly update = injectMutation(httpUpdate);
      readonly exportTasks = injectAction(httpExport);
    }

    const fixture = TestBed.createComponent(HttpMswHost);
    fixture.detectChanges();
    const { list, detail, update, exportTasks } = fixture.componentInstance;

    expectTypeOf(list.data).toEqualTypeOf<Signal<Task[] | undefined>>();
    expectTypeOf(detail.data).toEqualTypeOf<Signal<typeof TaskSchema.infer | undefined>>();
    expectTypeOf(update.mutateAsync).toEqualTypeOf<
      (args: UpdateTaskArgs) => Promise<typeof TaskSchema.infer>
    >();
    expectTypeOf(exportTasks.runAsync).toEqualTypeOf<() => Promise<Task[]>>();

    await vi.waitFor(() => expect(list.data()).toEqual(seed));
    await vi.waitFor(() => expect(detail.data()).toEqual(seed[1]));

    const updated = await update.mutateAsync({ id: '2', title: 'Updated via HttpClient' });
    expect(updated.title).toBe('Updated via HttpClient');
    expect(updated.version).toBe(seed[1].version + 1);

    await vi.waitFor(() => expect(detail.data()).toEqual(updated));
    await vi.waitFor(() => expect(list.data()?.[1]).toEqual(updated));

    const exported = await exportTasks.runAsync();
    expect(exported[1]).toEqual(updated);
  });

  it('runs HttpInterceptorFn, cancels in-flight HttpClient requests on reset(), and passes HttpErrorResponse through untouched', async () => {
    const interceptedUrls: string[] = [];
    const headerInterceptor: HttpInterceptorFn = (req, next) => {
      interceptedUrls.push(req.url);
      return next(req.clone({ setHeaders: { 'X-Gyro-Test': 'yes' } }));
    };

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([headerInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    const httpTesting = TestBed.inject(HttpTestingController);

    @Component({ selector: 'lib-http-testing-host', template: '' })
    class HttpTestingHost {
      readonly list = injectQuery(httpList);
      readonly update = injectMutation(httpUpdate);
      readonly exportTasks = injectAction(httpExport);
      readonly gyro = injectGyro();
    }

    const fixture = TestBed.createComponent(HttpTestingHost);
    fixture.detectChanges();
    const { list, update, exportTasks, gyro } = fixture.componentInstance;

    // 1. Interceptor runs and cancellation via gyro.reset() aborts the in-flight HttpClient request.
    const listReq = httpTesting.expectOne('/api/tasks');
    expect(listReq.request.headers.get('X-Gyro-Test')).toBe('yes');
    expect(listReq.cancelled).toBe(false);

    const mutPending = update.mutateAsync({ id: '1', title: 'Cancelled' });
    const mutReq = httpTesting.expectOne('/api/tasks/1');
    expect(mutReq.request.headers.get('X-Gyro-Test')).toBe('yes');

    gyro.reset();

    expect(listReq.cancelled).toBe(true);
    expect(mutReq.cancelled).toBe(true);
    await expect(mutPending).rejects.toThrow();

    // 2. HttpErrorResponse flows untouched to query ref.error(), mutation mutateAsync, and action runAsync.
    list.invalidate();
    const failingListReq = httpTesting.expectOne('/api/tasks');
    failingListReq.flush({ detail: 'Down' }, { status: 503, statusText: 'Service Unavailable' });

    await vi.waitFor(() => expect(list.status()).toBe('error'));
    const listErr = list.error();
    expect(listErr).toBeInstanceOf(HttpErrorResponse);
    expect(listErr instanceof HttpErrorResponse && listErr.status).toBe(503);

    const failingMut = update.mutateAsync({ id: 'missing', title: 'Nope' });
    const failingMutReq = httpTesting.expectOne('/api/tasks/missing');
    failingMutReq.flush({ detail: 'Not Found' }, { status: 404, statusText: 'Not Found' });

    const mutErr = await failingMut.catch((err: unknown) => err);
    expect(mutErr).toBeInstanceOf(HttpErrorResponse);
    expect(mutErr instanceof HttpErrorResponse && mutErr.status).toBe(404);
    expect(update.error()).toBe(mutErr);

    const failingAct = exportTasks.runAsync();
    const failingActReq = httpTesting.expectOne('/api/tasks');
    failingActReq.flush('Forbidden', { status: 403, statusText: 'Forbidden' });

    const actErr = await failingAct.catch((err: unknown) => err);
    expect(actErr).toBeInstanceOf(HttpErrorResponse);
    expect(actErr instanceof HttpErrorResponse && actErr.status).toBe(403);
    expect(exportTasks.error()).toBe(actErr);

    expect(interceptedUrls).toEqual([
      '/api/tasks',
      '/api/tasks/1',
      '/api/tasks',
      '/api/tasks/missing',
      '/api/tasks',
    ]);
    httpTesting.verify();
  });
});

describe('setQueryData and Change Channels at the public API', () => {
  const flushMicrotasks = () => vi.advanceTimersByTimeAsync(0);

  afterEach(() => {
    vi.useRealTimers();
  });

  it('proves injectGyro().setQueryData inference, cold seeding + LRU, undefined no-op, schema bypass, writes over a running fetch, and poll timer reset', async () => {
    vi.useFakeTimers();

    const validate = vi.fn((value: unknown) => TaskSchema['~standard'].validate(value));
    const spySchema = {
      '~standard': {
        version: 1 as const,
        vendor: 'seam-test',
        validate,
        types: TaskSchema['~standard'].types,
      },
    };

    const listCalls: ReturnType<typeof deferred<Task[]>>[] = [];
    const listSignals: AbortSignal[] = [];
    const seamList = defineQuery({
      handler: (_args, { signal }) => {
        const call = deferred<Task[]>();
        listCalls.push(call);
        listSignals.push(signal);
        return call.promise;
      },
      tags: [taskTags.all()],
      pollIntervalMs: 1_000,
    });

    const detailCalls: ReturnType<typeof deferred<unknown>>[] = [];
    const seamById = defineQuery({
      handler: (_id: string) => {
        const call = deferred<unknown>();
        detailCalls.push(call);
        return call.promise;
      },
      tags: (id) => [taskTags.byId(id)],
      schema: spySchema,
    });

    TestBed.configureTestingModule({ providers: [provideGyro({ maxIdleEntries: 2 })] });
    const gyro = TestBed.runInInjectionContext(() => injectGyro());

    // Compile-time inference checks for zero-arg and parameterized setQueryData (value & updater).
    expectTypeOf<QueryDataUpdater<Task[]>>().toEqualTypeOf<
      Task[] | ((prev: Task[] | undefined) => Task[] | undefined)
    >();
    void (() => {
      gyro.setQueryData(seamList, [...seed]);
      gyro.setQueryData(seamList, (prev) => {
        expectTypeOf(prev).toEqualTypeOf<Task[] | undefined>();
        return prev;
      });
      gyro.setQueryData(seamById, '1', seed[0]);
      gyro.setQueryData(seamById, '1', (prev) => {
        expectTypeOf(prev).toEqualTypeOf<typeof TaskSchema.infer | undefined>();
        return prev;
      });
      // @ts-expect-error zero-arg query rejects wrong data type
      gyro.setQueryData(seamList, 'invalid');
      // @ts-expect-error parameterized query requires args
      gyro.setQueryData(seamById, seed[0]);
      // @ts-expect-error parameterized query rejects wrong args type
      gyro.setQueryData(seamById, 123, seed[0]);
    });

    // Cold seeding subject to maxIdleEntries: 2 (evicts '1', keeps '2' and '3').
    gyro.setQueryData(seamById, '1', seed[0]);
    gyro.setQueryData(seamById, '2', () => seed[1]);
    gyro.setQueryData(seamById, '3', seed[2]);
    // Returning undefined for a cold entry is a no-op and does not evict '2' or '3'.
    gyro.setQueryData(seamById, '4', () => undefined);
    expect(validate).not.toHaveBeenCalled();

    const selectedId = signal('2');
    @Component({ selector: 'lib-seam-set-query-data-host', template: '' })
    class Host {
      readonly list = injectQuery(seamList);
      readonly detail = injectQuery(seamById, selectedId);
    }

    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const { list: listRef, detail: detailRef } = fixture.componentInstance;

    // Seeded '2' reads synchronously with 0 fetches and 0 schema validations.
    expect(detailRef.data()).toEqual(seed[1]);
    expect(detailRef.status()).toBe('success');
    expect(detailCalls).toHaveLength(0);
    expect(validate).not.toHaveBeenCalled();

    // Evicted '1' must fetch; let it fail, then overwrite error synchronously via setQueryData.
    selectedId.set('1');
    fixture.detectChanges();
    expect(detailCalls).toHaveLength(1);
    detailCalls[0].reject(new Error('500'));
    await flushMicrotasks();
    expect(detailRef.status()).toBe('error');

    gyro.setQueryData(seamById, '1', seed[0]);
    expect(detailRef.status()).toBe('success');
    expect(detailRef.error()).toBeUndefined();
    expect(detailRef.data()).toEqual(seed[0]);
    expect(validate).not.toHaveBeenCalled();

    // Queue a Trailing Refetch while the list's first fetch runs, then write over that fetch.
    expect(listCalls).toHaveLength(1);
    gyro.invalidate(taskTags.all());
    const pushedList = [{ ...seed[0], title: 'Pushed list' }];
    gyro.setQueryData(seamList, pushedList);

    expect(listSignals[0].aborted).toBe(false);
    expect(listRef.isFetching()).toBe(true);
    expect(listRef.isLoading()).toBe(false);
    expect(listRef.status()).toBe('success');
    expect(listRef.data()).toEqual(pushedList);

    // The write survives the fetch it overlapped; the one Trailing Refetch then replaces it.
    listCalls[0].resolve([...seed]);
    await flushMicrotasks();
    expect(listRef.data()).toEqual(pushedList);
    expect(listCalls).toHaveLength(2);
    listCalls[1].resolve([...seed]);
    await flushMicrotasks();
    expect(listRef.data()).toEqual(seed);
    expect(listRef.isFetching()).toBe(false);

    // Poll timer resets from the setQueryData write timestamp (t=600 -> next poll at t=1600).
    await vi.advanceTimersByTimeAsync(600);
    const updatedList = [{ ...seed[0], title: 'Pushed at 600' }];
    gyro.setQueryData(seamList, () => updatedList);
    // Undefined updater on existing entry leaves data and poll timer untouched.
    gyro.setQueryData(seamList, () => undefined);
    expect(listRef.data()).toEqual(updatedList);

    await vi.advanceTimersByTimeAsync(999);
    expect(listCalls).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(listCalls).toHaveLength(3);

    // Subsequent invalidation after direct write fetches normally.
    listCalls[2].resolve([...seed]);
    await flushMicrotasks();
    gyro.invalidate(taskTags.all());
    expect(listCalls).toHaveLength(4);
  });

  it('proves defineChannel (direct & Setup Factory), provideGyro({ channels }), subscriber-gated lifecycle, reset, destroy, and SSR no-op', async () => {
    vi.useFakeTimers();

    @Injectable({ providedIn: 'root' })
    class StreamEndpoint {
      readonly path = '/api/events';
    }

    const setupSpy = vi.fn();
    let directControls: ChannelControls<{ id: string }> | undefined;
    let factoryControls: ChannelControls<string> | undefined;
    const directCleanups: ReturnType<typeof vi.fn<() => void>>[] = [];
    const factoryCleanups: ReturnType<typeof vi.fn<() => void>>[] = [];

    const directChannel = defineChannel({
      connect: (controls: ChannelControls<{ id: string }>) => {
        directControls = controls;
        const cleanup = vi.fn();
        directCleanups.push(cleanup);
        return cleanup;
      },
      onEvent: (event, ctx) => {
        expectTypeOf(event).toEqualTypeOf<{ id: string }>();
        expectTypeOf(ctx).toEqualTypeOf<ChannelEventContext>();
        ctx.invalidate(taskTags.byId(event.id));
      },
      coalesceMs: 50,
    });

    const factoryChannel = defineChannel(() => {
      const endpoint = inject(StreamEndpoint);
      setupSpy(endpoint.path);
      return {
        connect: (controls: ChannelControls<string>) => {
          factoryControls = controls;
          const cleanup = vi.fn();
          factoryCleanups.push(cleanup);
          return cleanup;
        },
        onEvent: (event, ctx) => {
          expectTypeOf(event).toEqualTypeOf<string>();
          ctx.invalidate(taskTags.all());
        },
        coalesceMs: 50,
      };
    });

    expectTypeOf(directChannel).toEqualTypeOf<ChannelDefinition<{ id: string }>>();
    expectTypeOf(factoryChannel).toEqualTypeOf<ChannelDefinition<string>>();

    const calls: ReturnType<typeof deferred<Task[]>>[] = [];
    const polledList = defineQuery({
      handler: () => {
        const call = deferred<Task[]>();
        calls.push(call);
        return call.promise;
      },
      tags: [taskTags.all()],
    });
    const detailCalls: ReturnType<typeof deferred<Task>>[] = [];
    const detailQuery = defineQuery({
      handler: (_id: string) => {
        const call = deferred<Task>();
        detailCalls.push(call);
        return call.promise;
      },
      tags: (id) => [taskTags.byId(id)],
    });

    // Zero channels is valid.
    TestBed.configureTestingModule({ providers: [provideGyro({ channels: [] })] });
    TestBed.resetTestingModule();

    // Multiple heterogeneous channels registered at root.
    TestBed.configureTestingModule({
      providers: [provideGyro({ channels: [directChannel, factoryChannel] })],
    });

    // Neither Setup Factory nor connect runs before first active subscriber (even with SKIP).
    const detailId = signal<string | typeof SKIP>(SKIP);
    @Component({ selector: 'lib-seam-ch-skip', template: '' })
    class SkipHost {
      readonly detail = injectQuery(detailQuery, detailId);
    }
    const skipFixture = TestBed.createComponent(SkipHost);
    skipFixture.detectChanges();
    expect(setupSpy).not.toHaveBeenCalled();
    expect(directControls).toBeUndefined();
    expect(factoryControls).toBeUndefined();

    // First active subscriber (0 -> 1) connects both channels once.
    @Component({ selector: 'lib-seam-ch-list', template: '' })
    class ListHost {
      readonly tasks = injectQuery(polledList);
    }
    const listFixture1 = TestBed.createComponent(ListHost);
    listFixture1.detectChanges();
    calls[0].resolve([...seed]);
    await flushMicrotasks();

    expect(setupSpy).toHaveBeenCalledTimes(1);
    expect(setupSpy).toHaveBeenCalledWith('/api/events');
    expect(directCleanups).toHaveLength(1);
    expect(factoryCleanups).toHaveLength(1);

    // Unmounting all active subscribers (route swap) keeps channels connected.
    listFixture1.destroy();
    skipFixture.destroy();
    expect(directCleanups[0]).not.toHaveBeenCalled();
    expect(factoryCleanups[0]).not.toHaveBeenCalled();

    // Mounting again reuses the existing connection.
    const listFixture2 = TestBed.createComponent(ListHost);
    listFixture2.detectChanges();
    expect(directCleanups).toHaveLength(1);
    expect(factoryCleanups).toHaveLength(1);

    // Queue a pending coalesced burst, then reset(): disconnects, cancels timer, reconnects on next mount.
    factoryControls?.emit('pre-reset');
    expect(vi.getTimerCount()).toBe(1);
    TestBed.runInInjectionContext(() => injectGyro().reset());
    expect(directCleanups[0]).toHaveBeenCalledTimes(1);
    expect(factoryCleanups[0]).toHaveBeenCalledTimes(1);
    await flushMicrotasks();
    expect(vi.getTimerCount()).toBe(0);

    listFixture2.destroy();
    const listFixture3 = TestBed.createComponent(ListHost);
    listFixture3.detectChanges();
    expect(directCleanups).toHaveLength(2);
    expect(factoryCleanups).toHaveLength(2);
    expect(setupSpy).toHaveBeenCalledTimes(1);
    calls[1].resolve([...seed]);
    await flushMicrotasks();

    // Pre-reset burst must never fire after reconnect.
    await vi.advanceTimersByTimeAsync(200);
    expect(calls).toHaveLength(2);

    // Root destroy disconnects and cancels pending coalescing timers.
    factoryControls?.emit('before-destroy');
    expect(vi.getTimerCount()).toBe(1);
    TestBed.resetTestingModule();
    expect(directCleanups[1]).toHaveBeenCalledTimes(1);
    expect(factoryCleanups[1]).toHaveBeenCalledTimes(1);
    await flushMicrotasks();
    expect(vi.getTimerCount()).toBe(0);

    // SSR (PLATFORM_ID: 'server') is a complete no-op.
    const ssrConnect = vi.fn();
    const ssrSetup = vi.fn();
    const ssrChannel = defineChannel(() => {
      ssrSetup();
      return { connect: ssrConnect, onEvent: () => undefined, coalesceMs: 50 };
    });
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'server' },
        provideGyro({ channels: [ssrChannel] }),
      ],
    });
    const ssrFixture = TestBed.createComponent(ListHost);
    ssrFixture.detectChanges();
    expect(ssrSetup).not.toHaveBeenCalled();
    expect(ssrConnect).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
    expect(() => TestBed.runInInjectionContext(() => injectGyro().reset())).not.toThrow();
  });

  it('proves fixed-window coalesceMs (default 50ms, custom, 0 immediate, 10x burst, bounded latency, Trailing Refetch), immediate ctx.setQueryData, and reconnect()', async () => {
    vi.useFakeTimers();

    const summaryTag = defineTag('seam-summary');
    let defaultControls: ChannelControls<{ id: string }> | undefined;
    let boundedControls: ChannelControls<string> | undefined;
    let immediateControls: ChannelControls<Task> | undefined;

    const listCalls: ReturnType<typeof deferred<Task[]>>[] = [];
    const listDef = defineQuery({
      handler: () => {
        const call = deferred<Task[]>();
        listCalls.push(call);
        return call.promise;
      },
      tags: [taskTags.all()],
    });
    const detailCalls: ReturnType<typeof deferred<Task>>[] = [];
    const detailSignals: AbortSignal[] = [];
    const detailDef = defineQuery({
      handler: (_id: string, { signal }) => {
        const call = deferred<Task>();
        detailCalls.push(call);
        detailSignals.push(signal);
        return call.promise;
      },
      tags: (id) => [taskTags.byId(id)],
    });
    const summaryCalls: ReturnType<typeof deferred<number>>[] = [];
    const summaryDef = defineQuery({
      handler: () => {
        const call = deferred<number>();
        summaryCalls.push(call);
        return call.promise;
      },
      tags: [summaryTag()],
    });

    const defaultChannel = defineChannel({
      connect: (controls: ChannelControls<{ id: string }>) => {
        defaultControls = controls;
      },
      onEvent: (event, ctx) => {
        ctx.invalidate(taskTags.all(), taskTags.byId(event.id));
      },
      reconnectTags: [taskTags.all()],
    });

    const boundedChannel = defineChannel({
      connect: (controls: ChannelControls<string>) => {
        boundedControls = controls;
      },
      onEvent: (_event, ctx) => {
        ctx.invalidate(summaryTag());
      },
      coalesceMs: 100,
    });

    const immediateChannel = defineChannel({
      connect: (controls: ChannelControls<Task>) => {
        immediateControls = controls;
      },
      onEvent: (task, ctx) => {
        expectTypeOf(ctx.setQueryData).toEqualTypeOf<GyroHandle['setQueryData']>();
        ctx.setQueryData(detailDef, task.id, task);
      },
      coalesceMs: 0,
    });

    TestBed.configureTestingModule({
      providers: [provideGyro({ channels: [defaultChannel, boundedChannel, immediateChannel] })],
    });

    @Component({ selector: 'lib-seam-coalesce-host', template: '' })
    class Host {
      readonly list = injectQuery(listDef);
      readonly detail = injectQuery(detailDef, () => '1');
      readonly summary = injectQuery(summaryDef);
    }

    @Component({ selector: 'lib-seam-idle-detail', template: '' })
    class IdleDetailHost {
      readonly detail = injectQuery(detailDef, () => '2');
    }

    const fixture = TestBed.createComponent(Host);
    const idleFixture = TestBed.createComponent(IdleDetailHost);
    fixture.detectChanges();
    idleFixture.detectChanges();

    listCalls[0].resolve([...seed]);
    detailCalls[0].resolve(seed[0]);
    detailCalls[1].resolve(seed[1]);
    summaryCalls[0].resolve(1);
    await flushMicrotasks();

    // Unsubscribe detail('2') so it remains warm in cache with zero subscribers.
    idleFixture.destroy();

    // 1. Default 50ms window collapses 10 rapid burst events into 1 refetch.
    for (let i = 0; i < 10; i++) {
      defaultControls?.emit({ id: '1' });
    }
    await vi.advanceTimersByTimeAsync(49);
    expect(listCalls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(listCalls).toHaveLength(2);
    expect(detailCalls).toHaveLength(3);

    // 2. Trailing Refetch: invalidation flushing while listCalls[1] is in flight queues 1 trailing refetch.
    defaultControls?.emit({ id: '1' });
    await vi.advanceTimersByTimeAsync(50);
    expect(listCalls).toHaveLength(2);
    listCalls[1].resolve([...seed]);
    detailCalls[2].resolve(seed[0]);
    await flushMicrotasks();
    expect(listCalls).toHaveLength(3);
    listCalls[2].resolve([...seed]);
    detailCalls[3].resolve(seed[0]);
    await flushMicrotasks();

    // 3. Custom 100ms fixed window maintains bounded latency under continuous events.
    boundedControls?.emit('t0');
    await vi.advanceTimersByTimeAsync(40);
    boundedControls?.emit('t40');
    await vi.advanceTimersByTimeAsync(40);
    boundedControls?.emit('t80');
    expect(summaryCalls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(20); // t=100 -> flushes!
    expect(summaryCalls).toHaveLength(2);
    summaryCalls[1].resolve(2);
    await flushMicrotasks();

    // 4. reconnect() with reconnectTags invalidates only tagged entries (coalesced).
    defaultControls?.reconnect();
    defaultControls?.reconnect();
    await vi.advanceTimersByTimeAsync(50);
    expect(listCalls).toHaveLength(4);
    expect(summaryCalls).toHaveLength(2);
    listCalls[3].resolve([...seed]);
    await flushMicrotasks();

    // 5. reconnect() without reconnectTags on coalesceMs: 0 channel flushes synchronously:
    // refetches all active entries and marks idle detail('2') stale with zero background fetches.
    immediateControls?.reconnect();
    expect(vi.getTimerCount()).toBe(0);
    expect(listCalls).toHaveLength(5);
    expect(detailCalls).toHaveLength(5); // only active detail('1') refetched, not idle detail('2')
    expect(summaryCalls).toHaveLength(3);

    // 6. ctx.setQueryData applies synchronously, over a detail('1') fetch that carries on.
    const pushed: Task = { ...seed[0], title: 'Immediate WS push' };
    immediateControls?.emit(pushed);
    expect(detailSignals[4].aborted).toBe(false);
    expect(fixture.componentInstance.detail.data()).toEqual(pushed);
    expect(fixture.componentInstance.detail.isFetching()).toBe(true);
    detailCalls[4].resolve(seed[0]);
    await flushMicrotasks();
    expect(fixture.componentInstance.detail.data()).toEqual(pushed);
    expect(fixture.componentInstance.detail.isFetching()).toBe(false);

    // Remounting idle detail('2') refetches because reconnect() marked it stale.
    const remountedIdle = TestBed.createComponent(IdleDetailHost);
    remountedIdle.detectChanges();
    expect(remountedIdle.componentInstance.detail.data()).toEqual(seed[1]);
    expect(remountedIdle.componentInstance.detail.isFetching()).toBe(true);
    expect(detailCalls).toHaveLength(6);
  });
});
