import { HttpClient, provideHttpClient, withFetch } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { tasks } from '@gyro/mocks';
import { provideGyroTesting } from 'ng-gyro/testing';
import { App } from './app';
import { appConfig } from './app.config';
import { routes } from './app.routes';
import { TaskDetail } from './tasks/task-detail/task-detail';
import { TaskList } from './tasks/task-list/task-list';

describe('appConfig', () => {
  it('provides Angular HttpClient configured with fetch', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    TestBed.configureTestingModule({ providers: appConfig.providers });
    const http = TestBed.inject(HttpClient);

    const fetched = await new Promise((resolve, reject) => {
      http.get('/api/tasks').subscribe({ next: resolve, error: reject });
    });

    expect(fetched).toEqual(tasks);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    fetchSpy.mockRestore();
  });
});

describe('App', () => {
  it('displays a persistent header summary of open and done task counts', async () => {
    TestBed.configureTestingModule({
      providers: [provideRouter(routes), provideHttpClient(withFetch())],
    });
    const fixture = TestBed.createComponent(App);
    const count = (status: string) =>
      fixture.nativeElement
        .querySelector(`header [data-status-count="${status}"]`)
        ?.textContent?.trim();

    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(count('open')).toBe(String(tasks.filter((task) => task.status === 'open').length));
      expect(count('done')).toBe(String(tasks.filter((task) => task.status === 'done').length));
    });
  });

  it('updates the persistent header counts and detail view live on save, and shows the updated task back on /', async () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes, withComponentInputBinding()),
        provideHttpClient(withFetch()),
      ],
    });
    const fixture = TestBed.createComponent(App);
    const router = TestBed.inject(Router);
    const element: HTMLElement = fixture.nativeElement;
    const count = (status: string) =>
      element.querySelector(`header [data-status-count="${status}"]`)?.textContent?.trim();

    await router.navigateByUrl('/tasks/2');
    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(count('open')).toBe('2');
      expect(count('done')).toBe('1');
      expect(element.querySelector('h1')?.textContent?.trim()).toBe(tasks[1].title);
    });

    const input = element.querySelector<HTMLInputElement>('input[name="title"]');
    if (!input) throw new Error('Expected title input');
    input.value = 'Live updated title';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    const form = element.querySelector<HTMLFormElement>('form');
    if (!form) throw new Error('Expected title form');
    form.dispatchEvent(new Event('submit'));

    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(element.querySelector('h1')?.textContent?.trim()).toBe('Live updated title');
    });

    const toggleButton = [...element.querySelectorAll('button')].find((button) =>
      button.textContent?.includes('Mark done'),
    );
    if (!toggleButton) throw new Error('Expected status toggle button');
    toggleButton.click();

    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(count('open')).toBe('1');
      expect(count('done')).toBe('2');
    });

    await router.navigateByUrl('/');
    await vi.waitFor(async () => {
      await fixture.whenStable();
      const items = [...element.querySelectorAll('li')].map((li) => li.textContent?.trim());
      expect(items).toContain('Live updated title');
    });
  });
});

describe('App routes', () => {
  it('shows the task list at /', async () => {
    TestBed.configureTestingModule({
      providers: [provideRouter(routes), provideHttpClient(withFetch())],
    });
    const harness = await RouterTestingHarness.create();

    await harness.navigateByUrl('/', TaskList);
  });

  it('shows the task at /tasks/:id, with the id bound from the route', async () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes, withComponentInputBinding()),
        provideHttpClient(withFetch()),
      ],
    });
    const harness = await RouterTestingHarness.create();

    const detail = await harness.navigateByUrl('/tasks/2', TaskDetail);

    expect(detail.id()).toBe('2');
  });

  it('resolves the ng-gyro/testing secondary entry point by package name', () => {
    expect(provideGyroTesting).toBeTypeOf('function');
  });
});
