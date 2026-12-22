import { HttpClient, provideHttpClient, withFetch } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { tasks, type Task } from '@gyro/mocks';
import { GyroTestingController, provideGyroTesting } from 'ng-gyro/testing';
import { App } from './app';
import { appConfig } from './app.config';
import { routes } from './app.routes';
import { TaskDetail } from './tasks/task-detail/task-detail';
import { TaskList } from './tasks/task-list/task-list';
import * as tasksApi from './tasks/tasks.api';
import { tasksSseChannel, tasksWsChannel } from './tasks/tasks.channels';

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

  it('registers both tasksSseChannel and tasksWsChannel via provideGyro({ channels })', () => {
    TestBed.configureTestingModule({
      providers: [...appConfig.providers, provideGyroTesting()],
    });
    const gyro = TestBed.inject(GyroTestingController);

    expect(gyro.channel(tasksSseChannel).connected).toBe(false);
    expect(gyro.channel(tasksWsChannel).connected).toBe(false);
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

  it('displays realtime simulation controls on both list and detail routes and posts to /api/sim/*', async () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes, withComponentInputBinding()),
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    });
    const fixture = TestBed.createComponent(App);
    const router = TestBed.inject(Router);
    const httpTesting = TestBed.inject(HttpTestingController);
    const element: HTMLElement = fixture.nativeElement;

    const findButton = (label: string) => {
      const button = [...element.querySelectorAll('button')].find(
        (candidate) => candidate.textContent?.trim() === label,
      );
      if (!button) throw new Error(`Expected button "${label}"`);
      return button;
    };

    await router.navigateByUrl('/');
    fixture.detectChanges();
    httpTesting.expectOne('/api/tasks').flush([...tasks]);
    await fixture.whenStable();

    const controls = [
      { label: 'SSE update', path: '/api/sim/sse-update' },
      { label: 'SSE 10x burst', path: '/api/sim/sse-burst' },
      { label: 'SSE drop & reconnect', path: '/api/sim/sse-drop' },
      { label: 'WS push', path: '/api/sim/ws-push' },
    ];

    for (const control of controls) {
      findButton(control.label).click();
      fixture.detectChanges();
      const req = httpTesting.expectOne(control.path);
      expect(req.request.method).toBe('POST');
      expect(req.request.body).toEqual({});
      req.flush(tasks[1]);
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(findButton(control.label).disabled).toBe(false);
      });
    }

    await router.navigateByUrl('/tasks/3');
    fixture.detectChanges();
    httpTesting.expectOne('/api/tasks/3').flush(tasks[2]);
    await fixture.whenStable();

    findButton('WS push').click();
    fixture.detectChanges();
    const detailReq = httpTesting.expectOne('/api/sim/ws-push');
    expect(detailReq.request.method).toBe('POST');
    expect(detailReq.request.body).toEqual({ id: '3' });
    detailReq.flush(null, { status: 500, statusText: 'Server Error' });

    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(element.querySelector('[role="alert"]')?.textContent).toContain(
        'Could not trigger realtime simulation',
      );
    });
    httpTesting.verify();
  });

  it('updates persistent header counts and detail view immediately on WebSocket channel push with zero extra GETs', async () => {
    TestBed.configureTestingModule({
      providers: [...appConfig.providers, provideGyroTesting()],
    });
    const fixture = TestBed.createComponent(App);
    const router = TestBed.inject(Router);
    const gyro = TestBed.inject(GyroTestingController);
    const element: HTMLElement = fixture.nativeElement;
    const count = (status: string) =>
      element.querySelector(`header [data-status-count="${status}"]`)?.textContent?.trim();

    await router.navigateByUrl('/tasks/2');
    fixture.detectChanges();
    gyro.expectOne(tasksApi.list).flush([...tasks]);
    gyro.expectOne(tasksApi.byId, '2').flush(tasks[1]);

    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(count('open')).toBe('2');
      expect(count('done')).toBe('1');
      expect(element.querySelector('h1')?.textContent?.trim()).toBe(tasks[1].title);
    });

    const pushed: Task = {
      ...tasks[1],
      title: 'Pushed task [WS v2]',
      status: 'done',
      version: 2,
    };
    gyro.channel(tasksWsChannel).emit({ type: 'task:updated', task: pushed });

    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(count('open')).toBe('1');
      expect(count('done')).toBe('2');
      expect(element.querySelector('h1')?.textContent?.trim()).toBe(pushed.title);
    });
    gyro.verify();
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
