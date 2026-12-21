import {
  HttpClient,
  HttpErrorResponse,
  type HttpInterceptorFn,
  provideHttpClient,
  withFetch,
  withInterceptors,
} from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, inject, Injectable, signal, type Signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { tasks as seed, type Task, type TaskPatch } from '@gyro/mocks';
import { type } from 'arktype';
import { controlledSubscribable } from './lib/spec-helpers';
import {
  defineAction,
  defineMutation,
  defineQuery,
  defineTag,
  injectAction,
  injectGyro,
  injectMutation,
  injectQuery,
  SchemaValidationError,
  SKIP,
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
      handler: (args: { id: string; title: string }) =>
        args.id ? mutationCtrl.subscribable : mutationCtrl.subscribable,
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
    const syncSource = <T>(value: T) => {
      const unsubscribe = vi.fn();
      return {
        unsubscribe,
        subscribable: {
          subscribe(observer: {
            next: (v: T) => void;
            error: (e: unknown) => void;
            complete: () => void;
          }) {
            observer.next(value);
            return { unsubscribe };
          },
        },
      };
    };

    const qSrc = syncSource(seed[0]);
    const mSrc = syncSource(seed[1]);
    const aSrc = syncSource('done');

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
