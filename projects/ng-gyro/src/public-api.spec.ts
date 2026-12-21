import { Component, inject, Injectable, signal, type Signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { tasks as seed, type TaskPatch } from '@gyro/mocks';
import { type } from 'arktype';
import {
  defineAction,
  defineMutation,
  defineQuery,
  defineTag,
  injectAction,
  injectGyro,
  injectMutation,
  injectQuery,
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
