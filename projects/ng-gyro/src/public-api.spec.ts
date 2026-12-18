import { Component, inject, Injectable, signal, type Signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { tasks as seed } from '@gyro/mocks';
import { type } from 'arktype';
import { defineQuery, defineTag, injectQuery, SKIP } from './public-api';

// The leaf's seam: definitions written as an app writes them, read through `injectQuery` from the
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
