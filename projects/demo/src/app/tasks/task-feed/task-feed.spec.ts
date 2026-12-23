import { type HttpInterceptorFn, provideHttpClient, withInterceptors } from '@angular/common/http';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { tasks as seed } from '@gyro/mocks';
import { injectMutation } from 'ng-gyro';
import { testDefinition } from 'ng-gyro/testing';
import { stubIntersectionObserver } from '../../spec-helpers';
import * as tasks from '../tasks.api';
import { TaskFeed } from './task-feed';

/** Stands in for the task's own page, so only the feed's requests are counted. */
@Component({ selector: 'app-task-stub', template: '' })
class TaskStub {}

/**
 * Opens the feed over the mock backend holding `added` tasks beside the 3 seeded ones, after
 * `prepare` ran.
 */
async function open(added: number, prepare?: () => Promise<unknown>) {
  const bottom = stubIntersectionObserver();
  const reads: string[] = [];
  const recordReads: HttpInterceptorFn = (request, next) => {
    if (request.method === 'GET') reads.push(request.urlWithParams);
    return next(request);
  };
  TestBed.configureTestingModule({
    providers: [
      provideRouter([
        { path: 'feed', component: TaskFeed },
        { path: 'tasks/:id', component: TaskStub },
      ]),
      provideHttpClient(withInterceptors([recordReads])),
    ],
  });
  await testDefinition(tasks.addTasks).run({ count: added });
  await prepare?.();
  const harness = await RouterTestingHarness.create('/feed');
  const element = () => {
    if (!harness.routeNativeElement) throw new Error('Expected the feed page');
    return harness.routeNativeElement;
  };
  const ids = () =>
    [...element().querySelectorAll('li a')].map((a) => a.getAttribute('href')?.split('/').pop());
  const text = () => element().textContent ?? '';
  return {
    reads,
    harness,
    element,
    ids,
    text,
    setInView: bottom.setInView,
    triggerIsOn: bottom.isWatching,
    /** Waits until the page shows `expected`. */
    async shows(expected: string) {
      await vi.waitFor(async () => {
        await harness.fixture.whenStable();
        expect(text()).toContain(expected);
      });
    },
    /** Lets every request already answered reach the page. */
    async settle() {
      await new Promise((resolve) => setTimeout(resolve, 20));
      await harness.fixture.whenStable();
    },
  };
}

/** The ids of the tasks from `newest` down to `oldest`, as the feed lists them. */
const idsDown = (newest: number, oldest: number) =>
  Array.from({ length: newest - oldest + 1 }, (_value, index) => String(newest - index));

describe('TaskFeed', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('shows the 20 newest tasks, 20 more each time the bottom comes into view, and stops at the end', async () => {
    const feed = await open(42);
    expect(feed.text()).toContain('Loading tasks');

    await feed.shows('20 of 45');
    expect(feed.ids()).toEqual(idsDown(45, 26));
    feed.setInView(false);
    expect(feed.reads).toHaveLength(1);

    feed.setInView(true);
    await feed.shows('40 of 45');
    expect(feed.ids()).toEqual(idsDown(45, 6));

    // Still in view, as on a tall screen: the trigger carries on with no scroll.
    feed.setInView(true);
    await feed.shows('45 of 45');
    expect(feed.ids()).toEqual(idsDown(45, 1));

    expect(feed.triggerIsOn()).toBe(false);
    expect(feed.reads).toEqual([
      '/api/tasks?skip=0&take=20',
      '/api/tasks?skip=20&take=20',
      '/api/tasks?skip=40&take=20',
    ]);
  });

  it('keeps the loaded tasks in place while the next page loads, with a loading sign below them only', async () => {
    const feed = await open(30);
    await feed.shows('20 of 33');
    const firstRow = feed.element().querySelector('li');
    expect(feed.text()).not.toContain('Loading');

    feed.setInView(true);
    feed.harness.detectChanges();

    expect(feed.ids()).toEqual(idsDown(33, 14));
    const sign = feed.element().querySelector('[role="status"]');
    expect(sign?.textContent).toContain('Loading more');
    const list = feed.element().querySelector('ul');
    expect(list && sign && list.compareDocumentPosition(sign)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );

    await feed.shows('33 of 33');
    expect(feed.element().querySelector('li')).toBe(firstRow);
    expect(feed.text()).not.toContain('Loading');
  });

  it('shows every task loaded before on coming back from a task, with no request', async () => {
    const feed = await open(50);
    await feed.shows('20 of 53');
    feed.setInView(true);
    await feed.shows('40 of 53');

    await feed.harness.navigateByUrl('/tasks/30', TaskStub);
    await feed.harness.navigateByUrl('/feed', TaskFeed);

    expect(feed.ids()).toEqual(idsDown(53, 14));
    await feed.settle();
    expect(feed.reads).toHaveLength(2);
  });

  it('shows new tasks with no reload, as it carries the tag of all tasks', async () => {
    const feed = await open(0);
    await feed.shows('3 of 3');
    expect(feed.triggerIsOn()).toBe(false);

    const addTasks = TestBed.runInInjectionContext(() => injectMutation(tasks.addTasks));
    await addTasks.mutateAsync({ count: 100 });

    await feed.shows('20 of 103');
  });

  it('keeps the tasks when the next page fails, and tries again only once the bottom comes back into view', async () => {
    const reported = vi.spyOn(console, 'error').mockReturnValue();
    const feed = await open(20);
    await feed.shows('20 of 23');
    await testDefinition(tasks.failNextPage).run();

    feed.setInView(true);
    await vi.waitFor(() => expect(reported).toHaveBeenCalled());
    await feed.settle();
    feed.setInView(true);
    await feed.settle();

    expect(feed.reads).toHaveLength(2);
    expect(feed.ids()).toEqual(idsDown(23, 4));
    feed.setInView(false);
    feed.setInView(true);
    await feed.shows('23 of 23');
    reported.mockRestore();
  });

  it('says so when the first page fails', async () => {
    const feed = await open(0, () => testDefinition(tasks.failNextPage).run());

    await feed.shows('Could not load tasks');

    expect(feed.element().querySelector('[role="alert"]')).not.toBeNull();
    expect(feed.element().querySelector('ul')).toBeNull();
    expect(feed.triggerIsOn()).toBe(false);
  });

  it('deletes a task, and says so when that fails', async () => {
    const feed = await open(0);
    await feed.shows('3 of 3');
    const remove = (title: string) =>
      feed.element().querySelector<HTMLElement>(`[aria-label="Delete ${title}"]`)?.click();

    remove(seed[1].title);
    await feed.shows('2 of 2');
    expect(feed.ids()).toEqual(['3', '1']);

    await testDefinition(tasks.failNextSave).run();
    remove(seed[2].title);
    await feed.shows('Could not delete the task');
    expect(feed.ids()).toEqual(['3', '1']);
  });
});
