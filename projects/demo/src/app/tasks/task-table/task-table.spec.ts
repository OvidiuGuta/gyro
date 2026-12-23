import { Location } from '@angular/common';
import { provideHttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import type { Task, TaskPage } from '@gyro/mocks';
import { injectGyro } from 'ng-gyro';
import { GyroTestingController, provideGyroTesting } from 'ng-gyro/testing';
import { taskTags } from '../task-tags';
import * as tasks from '../tasks.api';
import { TaskTable } from './task-table';

const task = (id: string): Task => ({
  id,
  title: `Task ${id}`,
  status: 'open',
  updatedAt: '2026-12-10T14:30:00.000Z',
  version: 1,
});

/** A page of two tasks named after its number, out of 23 tasks. */
const pageOf = (page: number): TaskPage => ({
  items: [task(`${page}b`), task(`${page}a`)],
  total: 23,
});
const titlesOf = (page: number) => pageOf(page).items.map(({ title }) => title);

/** Opens `url` on the table page, and returns ways to move around and read it. */
async function open(url: string) {
  TestBed.configureTestingModule({
    providers: [
      provideRouter([{ path: 'table', component: TaskTable }], withComponentInputBinding()),
      provideHttpClient(),
      provideGyroTesting(),
    ],
  });
  const gyro = TestBed.inject(GyroTestingController);
  // Also starts following the browser's back button.
  TestBed.inject(Router).initialNavigation();
  const harness = await RouterTestingHarness.create(url);
  const element = () => {
    if (!harness.routeNativeElement) throw new Error('Expected the table page');
    return harness.routeNativeElement;
  };
  /** Waits until navigations and flushed answers have reached the page. */
  const settle = async () => {
    await new Promise((resolve) => setTimeout(resolve));
    await harness.fixture.whenStable();
  };
  return {
    gyro,
    settle,
    element,
    titles: () => [...element().querySelectorAll('tbody a')].map((a) => a.textContent?.trim()),
    dimmed: () => element().querySelector('table')?.classList.contains('opacity-50'),
    pageLinks: () =>
      [...element().querySelectorAll('nav a')].map((link) => link.textContent?.trim()),
    currentPage: () => element().querySelector('nav [aria-current="page"]')?.textContent?.trim(),
    goTo: async (page: number) => {
      const link = [...element().querySelectorAll<HTMLAnchorElement>('nav a')].find(
        (candidate) => candidate.textContent?.trim() === String(page),
      );
      if (!link) throw new Error(`Expected a link to page ${page}`);
      link.click();
      await settle();
    },
  };
}

describe('TaskTable', () => {
  it('shows the tasks of the page in the URL, each linking to its own page, with page numbers worked out from the total', async () => {
    const page = await open('/table?page=2');
    expect(page.element().textContent).toContain('Loading tasks');

    page.gyro.expectOne(tasks.page, 2).flush(pageOf(2));
    await page.settle();

    expect(page.titles()).toEqual(titlesOf(2));
    expect(page.element().querySelector('tbody a')?.getAttribute('href')).toBe('/tasks/2b');
    expect(page.pageLinks()).toEqual(['1', '2', '3']);
    expect(page.currentPage()).toBe('2');
    expect(page.element().textContent).toContain('23 tasks');
    page.gyro.verify();
  });

  it.each(['/table', '/table?page=0', '/table?page=1.5', '/table?page=last'])(
    'shows the first page at %s',
    async (url) => {
      const page = await open(url);

      page.gyro.expectOne(tasks.page, 1).flush(pageOf(1));
      await page.settle();

      expect(page.titles()).toEqual(titlesOf(1));
      expect(page.currentPage()).toBe('1');
    },
  );

  it('keeps the old rows, dimmed, until the rows of the new page replace them', async () => {
    const page = await open('/table');
    page.gyro.expectOne(tasks.page, 1).flush(pageOf(1));
    await page.settle();
    expect(page.dimmed()).toBe(false);

    await page.goTo(2);

    expect(page.currentPage()).toBe('2');
    expect(page.titles()).toEqual(titlesOf(1));
    expect(page.dimmed()).toBe(true);

    page.gyro.expectOne(tasks.page, 2).flush(pageOf(2));
    await page.settle();
    expect(page.titles()).toEqual(titlesOf(2));
    expect(page.dimmed()).toBe(false);
  });

  it('does not dim the rows while the page on screen refreshes in the background', async () => {
    const page = await open('/table');
    page.gyro.expectOne(tasks.page, 1).flush(pageOf(1));
    await page.settle();

    TestBed.runInInjectionContext(() => injectGyro()).invalidate(taskTags.all());
    await page.settle();

    const refresh = page.gyro.expectOne(tasks.page, 1);
    expect(page.titles()).toEqual(titlesOf(1));
    expect(page.dimmed()).toBe(false);
    refresh.flush({ items: [task('new')], total: 24 });
    await page.settle();
    expect(page.titles()).toEqual(['Task new']);
  });

  it('goes back to a loaded page with the back button, showing it at once with no request', async () => {
    const page = await open('/table');
    page.gyro.expectOne(tasks.page, 1).flush(pageOf(1));
    await page.settle();
    await page.goTo(2);
    page.gyro.expectOne(tasks.page, 2).flush(pageOf(2));
    await page.settle();

    TestBed.inject(Location).back();
    await page.settle();

    expect(page.currentPage()).toBe('1');
    expect(page.titles()).toEqual(titlesOf(1));
    expect(page.dimmed()).toBe(false);
    page.gyro.verify();
  });

  it("shows an error and none of the old page's rows when the new page fails, keeping the page numbers", async () => {
    const page = await open('/table');
    page.gyro.expectOne(tasks.page, 1).flush(pageOf(1));
    await page.settle();
    await page.goTo(2);

    page.gyro.expectOne(tasks.page, 2).error(new Error('Server error'));
    await page.settle();

    expect(page.element().querySelector('[role="alert"]')?.textContent).toContain(
      'Could not load this page',
    );
    expect(page.element().querySelector('table')).toBeNull();
    expect(page.pageLinks()).toEqual(['1', '2', '3']);
    expect(page.currentPage()).toBe('2');
  });

  it('says so when the page holds no tasks', async () => {
    const page = await open('/table?page=9');

    page.gyro.expectOne(tasks.page, 9).flush({ items: [], total: 23 });
    await page.settle();

    expect(page.element().querySelector('tbody')?.textContent).toContain('No tasks here');
  });
});
