import { type HttpInterceptorFn, provideHttpClient, withInterceptors } from '@angular/common/http';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { tasks as seed, type TaskPage } from '@gyro/mocks';
import { injectGyro, injectMutation } from 'ng-gyro';
import { GyroTestingController, provideGyroTesting, testDefinition } from 'ng-gyro/testing';
import { stubIntersectionObserver } from '../../spec-helpers';
import { taskTags } from '../task-tags';
import * as tasks from '../tasks.api';
import { TaskFeed } from './task-feed';

/** Stands in for the task's own page, so only the feed's requests are counted. */
@Component({ selector: 'app-task-stub', template: '' })
class TaskStub {}

const feedRoutes = provideRouter([
  { path: 'feed', component: TaskFeed },
  { path: 'tasks/:id', component: TaskStub },
]);

/** Goes to the feed page, and returns ways to read it. */
async function show() {
  const bottom = stubIntersectionObserver();
  const harness = await RouterTestingHarness.create('/feed');
  const element = () => {
    if (!harness.routeNativeElement) throw new Error('Expected the feed page');
    return harness.routeNativeElement;
  };
  const text = () => element().textContent ?? '';
  return {
    harness,
    element,
    text,
    ids: () =>
      [...element().querySelectorAll('li a')].map((a) => a.getAttribute('href')?.split('/').pop()),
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

/** Opens the feed over the mock backend holding `added` tasks beside the 3 seeded ones. */
async function open(added: number) {
  const reads: string[] = [];
  const recordReads: HttpInterceptorFn = (request, next) => {
    if (request.method === 'GET') reads.push(request.urlWithParams);
    return next(request);
  };
  TestBed.configureTestingModule({
    providers: [feedRoutes, provideHttpClient(withInterceptors([recordReads]))],
  });
  await testDefinition(tasks.addTasks).run({ count: added });
  return { ...(await show()), reads };
}

/** Opens the feed over 63 tasks with 3 pages loaded and the bottom out of view. */
async function openThreePages() {
  const feed = await open(60);
  for (const shown of [20, 40]) {
    await feed.shows(`${shown} of 63`);
    feed.setInView(true);
  }
  await feed.shows('60 of 63');
  feed.setInView(false);
  const { mutateAsync } = TestBed.runInInjectionContext(() => injectMutation(tasks.addTasks));
  return { ...feed, addTasks: (count: number) => mutateAsync({ count }) };
}

/** The ids of the tasks from `newest` down to `oldest`, as the feed lists them. */
const idsDown = (newest: number, oldest: number) =>
  Array.from({ length: newest - oldest + 1 }, (_value, index) => String(newest - index));

/** The Page Result holding the tasks from `newest` down to `oldest`, out of `total`. */
const pageDown = (newest: number, oldest: number, total = 23): TaskPage => ({
  items: idsDown(newest, oldest).map((id) => ({ ...seed[0], id })),
  total,
});

/** Opens the feed with every request answered by the test, a page at a time. */
async function openUnanswered() {
  TestBed.configureTestingModule({
    providers: [feedRoutes, provideHttpClient(), provideGyroTesting()],
  });
  return { ...(await show()), gyro: TestBed.inject(GyroTestingController) };
}

/** `openUnanswered`, with the first 20 of 23 tasks loaded. */
async function openFirstPage() {
  const feed = await openUnanswered();
  feed.gyro.expectOne(tasks.feed).flush(pageDown(23, 4));
  await feed.shows('20 of 23');
  return feed;
}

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

  it('refreshes all 3 loaded pages in order after tasks are added or deleted, repeating and missing none', async () => {
    const feed = await openThreePages();
    const refresh = ['skip=0', 'skip=20', 'skip=40'].map((skip) => `/api/tasks?${skip}&take=20`);

    await feed.addTasks(5);
    await feed.shows('60 of 68');
    expect(feed.ids()).toEqual(idsDown(68, 9));
    expect(feed.reads.slice(3)).toEqual(refresh);

    feed.element().querySelector<HTMLElement>('[aria-label^="Delete"]')?.click();
    await feed.shows('60 of 67');
    expect(feed.ids()).toEqual(idsDown(67, 8));
    expect(feed.reads.slice(6)).toEqual(refresh);
  });

  it('takes a deleted task away at once, before the server answers, and puts it back in its place when that fails', async () => {
    const feed = await open(0);
    await feed.shows('3 of 3');
    await testDefinition(tasks.failNextSave).run();

    feed.element().querySelector<HTMLElement>(`[aria-label="Delete ${seed[1].title}"]`)?.click();
    feed.harness.detectChanges();
    expect(feed.ids()).toEqual(['3', '1']);
    expect(feed.reads).toHaveLength(1);

    await feed.shows('Could not delete the task');
    expect(feed.ids()).toEqual(['3', '2', '1']);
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

  describe('while a page is loading or has failed', () => {
    it('says it is loading until the first page answers, and says so when that fails', async () => {
      const feed = await openUnanswered();
      expect(feed.text()).toContain('Loading tasks');

      const call = feed.gyro.expectOne(tasks.feed);
      expect(call.page).toEqual({ skip: 0, take: 20 });
      call.error(new Error('Down'));
      await feed.shows('Could not load tasks');

      expect(feed.text()).not.toContain('Loading');
      expect(feed.element().querySelector('[role="alert"]')).not.toBeNull();
      expect(feed.element().querySelector('ul')).toBeNull();
      expect(feed.triggerIsOn()).toBe(false);
    });

    it('keeps the loaded tasks in place while the next page loads, with a loading sign below them only', async () => {
      const feed = await openFirstPage();
      const firstRow = feed.element().querySelector('li');
      expect(feed.text()).not.toContain('Loading');

      feed.setInView(true);
      feed.harness.detectChanges();

      expect(feed.ids()).toEqual(idsDown(23, 4));
      const sign = feed.element().querySelector('[role="status"]');
      expect(sign?.textContent).toContain('Loading more');
      const list = feed.element().querySelector('ul');
      expect(list && sign && list.compareDocumentPosition(sign)).toBe(
        Node.DOCUMENT_POSITION_FOLLOWING,
      );

      const next = feed.gyro.expectOne(tasks.feed);
      expect(next.page).toEqual({ skip: 20, take: 20 });
      next.flush(pageDown(3, 1));
      await feed.shows('23 of 23');
      expect(feed.ids()).toEqual(idsDown(23, 1));
      expect(feed.element().querySelector('li')).toBe(firstRow);
      expect(feed.text()).not.toContain('Loading');
      expect(feed.triggerIsOn()).toBe(false);
    });

    it('shows the loading sign at once at the bottom during a refresh, and loads the next page after it', async () => {
      const feed = await openFirstPage();
      TestBed.runInInjectionContext(() => injectGyro()).invalidate(taskTags.all());
      const refresh = feed.gyro.expectOne(tasks.feed);
      feed.harness.detectChanges();
      expect(feed.text()).not.toContain('Loading');

      feed.setInView(true);
      feed.harness.detectChanges();
      expect(feed.text()).toContain('Loading more');
      expect(feed.ids()).toEqual(idsDown(23, 4));
      feed.gyro.expectNone(tasks.feed);

      refresh.flush(pageDown(24, 5, 24));
      const next = await vi.waitFor(() => feed.gyro.expectOne(tasks.feed));
      expect(next.page).toEqual({ skip: 20, take: 20 });
      next.flush(pageDown(4, 1, 24));
      await feed.shows('24 of 24');
      expect(feed.ids()).toEqual(idsDown(24, 1));
    });

    it('keeps the tasks when the next page fails, and asks for it again only once Retry is pressed', async () => {
      const feed = await openFirstPage();

      feed.setInView(true);
      feed.gyro.expectOne(tasks.feed).error(new Error('Down'));
      await feed.shows('Could not load more');

      expect(feed.ids()).toEqual(idsDown(23, 4));
      expect(feed.text()).not.toContain('Loading');
      expect(feed.text()).not.toContain('Could not load tasks');
      const message = feed.element().querySelector('[role="alert"]');
      const list = feed.element().querySelector('ul');
      expect(list && message && list.compareDocumentPosition(message)).toBe(
        Node.DOCUMENT_POSITION_FOLLOWING,
      );

      expect(feed.triggerIsOn()).toBe(false);
      feed.setInView(false);
      feed.setInView(true);
      feed.gyro.expectNone(tasks.feed);

      const retry = message?.querySelector('button');
      expect(retry?.textContent?.trim()).toBe('Retry');
      retry?.click();
      feed.harness.detectChanges();
      expect(feed.text()).not.toContain('Could not load more');
      expect(feed.text()).toContain('Loading more');

      const again = feed.gyro.expectOne(tasks.feed);
      expect(again.page).toEqual({ skip: 20, take: 20 });
      again.flush(pageDown(3, 1));
      await feed.shows('23 of 23');
      expect(feed.ids()).toEqual(idsDown(23, 1));
      feed.gyro.verify();
    });
  });
});
