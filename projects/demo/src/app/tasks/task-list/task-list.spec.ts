import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ErrorHandler } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { tasks as seed, type Task } from '@gyro/mocks';
import { injectPaginatedQuery } from 'ng-gyro';
import { GyroTestingController, provideGyroTesting, stub } from 'ng-gyro/testing';
import type { MockInstance } from 'vitest';
import * as tasks from '../tasks.api';
import { TaskList } from './task-list';

describe('TaskList', () => {
  it('shows a loading state while pending, then the rendered task titles when flushed', async () => {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), provideGyroTesting()],
    });
    const gyro = TestBed.inject(GyroTestingController);
    const fixture = TestBed.createComponent(TaskList);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Loading tasks');

    gyro.expectOne(tasks.list).flush([...seed]);

    await vi.waitFor(async () => {
      await fixture.whenStable();
      const items = fixture.nativeElement.querySelectorAll('li');
      expect([...items].map((li: HTMLElement) => li.textContent?.trim())).toEqual(
        seed.map((task) => task.title),
      );
    });
    gyro.verify();
  });

  it('links each task to its page', async () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideGyroTesting(stub(tasks.list, [...seed])),
      ],
    });
    const fixture = TestBed.createComponent(TaskList);

    await vi.waitFor(async () => {
      await fixture.whenStable();
      const links = fixture.nativeElement.querySelectorAll('li a');
      expect([...links].map((a: HTMLAnchorElement) => a.getAttribute('href'))).toEqual(
        seed.map((task) => `/tasks/${task.id}`),
      );
    });
  });

  it.each([
    { url: '/', args: undefined, tab: 'All' },
    { url: '/?status=open', args: 'open', tab: 'Open' },
    { url: '/?status=done', args: 'done', tab: 'Done' },
    { url: '/?status=archived', args: undefined, tab: 'All' },
  ] as const)('shows the tasks and the current tab for $url', async ({ url, args, tab }) => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: '', component: TaskList }], withComponentInputBinding()),
        provideHttpClient(),
        provideGyroTesting(),
      ],
    });
    const gyro = TestBed.inject(GyroTestingController);
    const harness = await RouterTestingHarness.create(url);

    gyro.expectOne(tasks.list, (status) => status === args).flush([seed[2]]);

    await vi.waitFor(async () => {
      await harness.fixture.whenStable();
      expect(harness.routeNativeElement?.querySelector('li')?.textContent).toContain(seed[2].title);
    });
    const current = harness.routeNativeElement?.querySelector('nav [aria-current="page"]');
    expect(current?.textContent?.trim()).toBe(tab);
    gyro.verify();
  });

  it('says so when no task has the chosen status', async () => {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), provideGyroTesting(stub(tasks.list, []))],
    });
    const fixture = TestBed.createComponent(TaskList);
    fixture.componentRef.setInput('status', 'done');

    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(fixture.nativeElement.querySelector('ul')?.textContent).toContain('No tasks here');
    });
  });

  it('shows an error instead of the tasks when loading fails', async () => {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), provideGyroTesting()],
    });
    const gyro = TestBed.inject(GyroTestingController);
    const fixture = TestBed.createComponent(TaskList);
    fixture.detectChanges();

    gyro.expectOne(tasks.list).error(new Error('Server error'));

    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(fixture.nativeElement.textContent).toContain('Could not load tasks');
    });
    expect(fixture.nativeElement.querySelector('ul')).toBeNull();
    gyro.verify();
  });
});

describe('TaskList saves', () => {
  const [first, second, third] = seed;
  const created = (id: string, title: string): Task => ({ ...third, id, title });

  /** Mounts the list with the seed tasks loaded, and returns ways to use the page and read it. */
  async function mount() {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), provideGyroTesting()],
    });
    const gyro = TestBed.inject(GyroTestingController);
    const fixture = TestBed.createComponent(TaskList);
    const element: HTMLElement = fixture.nativeElement;
    const settle = async () => {
      // One turn of the event loop, so every promise a settled save or fetch leads to has run.
      await new Promise((resolve) => setTimeout(resolve));
      await fixture.whenStable();
    };
    await settle();
    gyro.expectOne(tasks.list).flush([...seed]);
    await settle();

    const input = () => {
      const found = element.querySelector('input');
      if (!found) throw new Error('Expected the new-task field');
      return found;
    };
    return {
      gyro,
      fixture,
      settle,
      input,
      titles: () => [...element.querySelectorAll('li')].map((li) => li.textContent?.trim()),
      links: () => [...element.querySelectorAll('li a[href]')].map((a) => a.getAttribute('href')),
      alert: () => element.querySelector('[role="alert"]')?.textContent?.trim(),
      async add(title: string) {
        input().value = title;
        input().dispatchEvent(new Event('input'));
        fixture.detectChanges();
        element.querySelector('form')?.dispatchEvent(new Event('submit', { cancelable: true }));
        await settle();
      },
      async remove(title: string) {
        element.querySelector<HTMLButtonElement>(`button[aria-label="Delete ${title}"]`)?.click();
        await settle();
      },
    };
  }

  let reported: MockInstance<typeof console.error>;
  beforeEach(() => {
    reported = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => reported.mockRestore());

  const seedTitles = seed.map(({ title }) => title);
  const seedLinks = seed.map(({ id }) => `/tasks/${id}`);

  it('shows a new task at once without a link, then the saved one with its link before any refetch lands', async () => {
    const { gyro, settle, titles, links, add, alert } = await mount();

    await add('Created');
    expect(titles()).toEqual([...seedTitles, 'Created']);
    expect(links()).toEqual(seedLinks);

    gyro.expectOne(tasks.create, { title: 'Created' }).flush(created('4', 'Created'));
    await settle();
    expect(titles()).toEqual([...seedTitles, 'Created']);
    expect(links()).toEqual([...seedLinks, '/tasks/4']);

    gyro.expectOne(tasks.list).flush([...seed, created('4', 'Created')]);
    await settle();
    expect(titles()).toEqual([...seedTitles, 'Created']);
    expect(links()).toEqual([...seedLinks, '/tasks/4']);
    expect(alert()).toBeUndefined();
    expect(reported).not.toHaveBeenCalled();
    gyro.verify();
  });

  it('shows two overlapping creates once each, whatever a refetch running between them brings', async () => {
    const { gyro, settle, titles, links, add } = await mount();
    const [a, b] = [created('4', 'A'), created('5', 'B')];
    const both = [...seedTitles, 'A', 'B'];

    await add('A');
    await add('B');
    expect(titles()).toEqual(both);

    gyro.expectOne(tasks.create, { title: 'A' }).flush(a);
    await settle();
    expect(titles()).toEqual(both);
    expect(links()).toEqual([...seedLinks, '/tasks/4']);
    const refetch = gyro.expectOne(tasks.list);

    gyro.expectOne(tasks.create, { title: 'B' }).flush(b);
    await settle();
    expect(titles()).toEqual(both);

    // The server read its tasks after it had saved B, so the result holds B already.
    refetch.flush([...seed, a, b]);
    await settle();
    expect(titles()).toEqual(both);
    expect(links()).toEqual([...seedLinks, '/tasks/4', '/tasks/5']);

    gyro.expectOne(tasks.list).flush([...seed, a, b]);
    await settle();
    expect(titles()).toEqual(both);
    gyro.verify();
  });

  it('holds only the saved task in a list no tab shows', async () => {
    const { gyro, fixture, settle, titles, links, add } = await mount();
    fixture.componentRef.setInput('status', 'open');
    await settle();
    gyro.expectOne(tasks.list, (status) => status === 'open').flush([second, third]);
    await settle();

    await add('Created');
    gyro.expectOne(tasks.create, { title: 'Created' }).flush(created('4', 'Created'));
    await settle();
    fixture.componentRef.setInput('status', undefined);
    await settle();

    expect(titles()).toEqual([...seedTitles, 'Created']);
    expect(links()).toEqual([...seedLinks, '/tasks/4']);
  });

  it('drops a new task whose save fails, says so, and gives its title back to an empty field', async () => {
    const { gyro, settle, titles, input, alert, add } = await mount();
    await add('Created');
    expect(input().value).toBe('');
    const failure = new Error('Server error');

    gyro.expectOne(tasks.create, { title: 'Created' }).error(failure);
    await settle();

    expect(titles()).toEqual(seedTitles);
    expect(alert()).toBe('Could not add "Created".');
    expect(input().value).toBe('Created');
    expect(reported).toHaveBeenCalledExactlyOnceWith('Could not add "Created".', failure);

    await add('Created');
    expect(alert()).toBeUndefined();
  });

  it('does not blame the save when showing the saved task fails, and hands that error to ErrorHandler', async () => {
    const { gyro, settle, input, alert, add } = await mount();
    const handleError = vi.spyOn(TestBed.inject(ErrorHandler), 'handleError').mockReturnValue();
    const bug = new Error('unexpected data');
    const saved: Task = {
      ...third,
      get id(): string {
        throw bug;
      },
    };

    await add('Created');
    gyro.expectOne(tasks.create, { title: 'Created' }).flush(saved);
    await settle();

    expect(handleError).toHaveBeenCalledExactlyOnceWith(bug);
    expect(alert()).toBeUndefined();
    expect(input().value).toBe('');
  });

  it('reports a failed create even when another one started after it, keeping what is typed since', async () => {
    const { gyro, settle, titles, input, alert, add } = await mount();
    await add('A');
    await add('B');
    input().value = 'Half typed';
    input().dispatchEvent(new Event('input'));

    gyro.expectOne(tasks.create, { title: 'A' }).error(new Error('Server error'));
    await settle();

    expect(titles()).toEqual([...seedTitles, 'B']);
    expect(alert()).toBe('Could not add "A".');
    expect(input().value).toBe('Half typed');
  });

  it('removes a deleted task at once, and puts it back in its place with a message when the save fails', async () => {
    const { gyro, settle, titles, alert, remove } = await mount();

    await remove(second.title);
    expect(titles()).toEqual([first.title, third.title]);

    const failure = new Error('Server error');
    gyro.expectOne(tasks.remove, '2').error(failure);
    await settle();
    expect(titles()).toEqual(seedTitles);
    const message = `Could not delete "${second.title}".`;
    expect(alert()).toBe(message);
    expect(reported).toHaveBeenCalledExactlyOnceWith(message, failure);

    await remove(second.title);
    expect(alert()).toBeUndefined();
  });
});

describe('TaskList creates in the feed', () => {
  const newestFirst = [...seed].reverse();
  const created: Task = { ...seed[2], id: '4', title: 'Created' };
  const FEED = '/api/tasks?skip=0&take=20';

  /** Opens the list with the feed loaded beside it, submits a new task, and returns its save. */
  async function createBesideFeed() {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    const http = TestBed.inject(HttpTestingController);
    const feed = TestBed.runInInjectionContext(() => injectPaginatedQuery(tasks.feed));
    const fixture = TestBed.createComponent(TaskList);
    const settle = async () => {
      await new Promise((resolve) => setTimeout(resolve));
      TestBed.tick();
    };
    await settle();
    http.expectOne('/api/tasks').flush([...seed]);
    http.expectOne(FEED).flush({ items: newestFirst, total: 3 });
    await settle();
    const element: HTMLElement = fixture.nativeElement;
    const input = element.querySelector('input');
    if (!input) throw new Error('Expected the new-task field');
    input.value = created.title;
    input.dispatchEvent(new Event('input'));
    TestBed.tick();
    element.querySelector('form')?.dispatchEvent(new Event('submit', { cancelable: true }));
    await settle();
    const save = http.expectOne({ method: 'POST', url: '/api/tasks' });
    return { http, feed, fixture, settle, save };
  }

  it('shows the new task at the top of the feed, then the saved one in its place, never both', async () => {
    const { http, feed, settle, save } = await createBesideFeed();
    expect(feed.data()).toEqual([expect.objectContaining({ title: 'Created' }), ...newestFirst]);
    expect(feed.data()?.[0].id).not.toBe(created.id);

    save.flush(created);
    await settle();
    expect(feed.data()).toEqual([created, ...newestFirst]);

    http.expectOne(FEED).flush({ items: [created, ...newestFirst], total: 4 });
    await settle();
    expect(feed.data()).toEqual([created, ...newestFirst]);
  });

  it('does so after the user has left the list, and over a refresh that already brings the saved task', async () => {
    const { http, feed, fixture, settle, save } = await createBesideFeed();
    fixture.destroy();
    feed.invalidate();
    const refresh = http.expectOne(FEED);

    save.flush(created);
    await settle();
    expect(feed.data()).toEqual([created, ...newestFirst]);

    refresh.flush({ items: [created, ...newestFirst], total: 4 });
    await settle();
    expect(feed.data()).toEqual([created, ...newestFirst]);
  });
});
