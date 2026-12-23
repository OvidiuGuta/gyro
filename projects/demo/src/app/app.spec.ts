import { Location } from '@angular/common';
import { HttpClient, provideHttpClient, withFetch } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { tasks, type Task } from '@gyro/mocks';
import { GyroTestingController, provideGyroTesting, stub } from 'ng-gyro/testing';
import { App } from './app';
import { appConfig } from './app.config';
import { routes } from './app.routes';
import { TaskDetail } from './tasks/task-detail/task-detail';
import { TaskFeed } from './tasks/task-feed/task-feed';
import { TaskList } from './tasks/task-list/task-list';
import { TaskTable } from './tasks/task-table/task-table';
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

  it.each([
    { url: '/', current: 'Tasks' },
    { url: '/?status=open', current: 'Tasks' },
    { url: '/feed', current: 'Feed' },
    { url: '/table?page=2', current: 'Table' },
  ])(
    'links to the task list, the feed and the table in the header, marking $current at $url',
    async ({ url, current }) => {
      TestBed.configureTestingModule({ providers: [...appConfig.providers, provideGyroTesting()] });
      const fixture = TestBed.createComponent(App);
      const element: HTMLElement = fixture.nativeElement;

      await TestBed.inject(Router).navigateByUrl(url);
      await fixture.whenStable();

      const links = [...element.querySelectorAll('header nav a')];
      expect(links.map((link) => [link.textContent?.trim(), link.getAttribute('href')])).toEqual([
        ['Tasks', '/'],
        ['Feed', '/feed'],
        ['Table', '/table'],
      ]);
      const marked = links.filter((link) => link.hasAttribute('aria-current'));
      expect(marked.map((link) => link.textContent?.trim())).toEqual([current]);
    },
  );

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

  it.each(['saved', 'failed'] as const)(
    'shows an edit in the detail, the header and the list while the save is pending, whether it is then %s',
    async (outcome) => {
      TestBed.configureTestingModule({
        providers: [...appConfig.providers, provideGyroTesting()],
      });
      const fixture = TestBed.createComponent(App);
      const router = TestBed.inject(Router);
      const gyro = TestBed.inject(GyroTestingController);
      const element: HTMLElement = fixture.nativeElement;
      const count = (status: string) =>
        element.querySelector(`header [data-status-count="${status}"]`)?.textContent?.trim();
      const listed = () =>
        [...element.querySelectorAll('li')].map((li) => [
          li.textContent?.trim(),
          li.querySelector('[role="img"]')?.getAttribute('aria-label'),
        ]);
      await router.navigateByUrl('/tasks/2');
      fixture.detectChanges();
      gyro.expectOne(tasksApi.list).flush([...tasks]);
      gyro.expectOne(tasksApi.byId, '2').flush(tasks[1]);
      const toggle = () =>
        [...element.querySelectorAll('button')].find(
          (button) => button.textContent?.trim() === 'Mark done',
        );
      await vi.waitFor(async () => {
        await fixture.whenStable();
        expect(count('open')).toBe('2');
        expect(toggle()).toBeDefined();
      });

      toggle()?.click();
      fixture.detectChanges();
      expect(element.textContent).toContain('Mark open');
      expect([count('open'), count('done')]).toEqual(['1', '2']);
      const save = gyro.expectOne(tasksApi.update, { id: '2', status: 'done' });
      await router.navigateByUrl('/');
      await fixture.whenStable();
      expect(listed()[1]).toEqual([tasks[1].title, 'done']);

      // The list is on screen and the detail is not, so only the list is refetched.
      const done: Task = { ...tasks[1], status: 'done', version: 2 };
      if (outcome === 'saved') save.flush(done);
      else save.error(new Error('Server error'));
      await vi.waitFor(() =>
        gyro
          .expectOne(tasksApi.list)
          .flush(tasks.map((task) => (task.id === '2' && outcome === 'saved' ? done : task))),
      );
      await fixture.whenStable();
      expect(listed()[1]).toEqual([tasks[1].title, outcome === 'saved' ? 'done' : 'open']);
      expect(count('done')).toBe(outcome === 'saved' ? '2' : '1');
      gyro.verify();
    },
  );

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

  describe('status tabs', () => {
    const [first, second, third] = tasks;
    const allTasks = (status: Task['status'] | undefined) => status === undefined;

    /** Opens each tab once, so every list is cached, and returns ways to move around and read the page. */
    async function visitEveryTab() {
      TestBed.configureTestingModule({
        providers: [...appConfig.providers, provideGyroTesting()],
      });
      const fixture = TestBed.createComponent(App);
      const router = TestBed.inject(Router);
      const gyro = TestBed.inject(GyroTestingController);
      const element: HTMLElement = fixture.nativeElement;
      const page = {
        counts: () =>
          ['open', 'done'].map((status) =>
            element.querySelector(`header [data-status-count="${status}"]`)?.textContent?.trim(),
          ),
        currentTab: () => element.querySelector('nav [aria-current="page"]')?.textContent?.trim(),
        titles: () => [...element.querySelectorAll('li')].map((li) => li.textContent?.trim()),
        click: (label: string) =>
          [...element.querySelectorAll('button')]
            .find((button) => button.textContent?.trim() === label)
            ?.click(),
      };
      /** Waits until flushed answers and pushes have reached the page. */
      const settle = async () => {
        await new Promise((resolve) => setTimeout(resolve));
        await fixture.whenStable();
      };
      const open = async (url: string) => {
        await router.navigateByUrl(url);
        await fixture.whenStable();
      };
      // Also starts following the browser's back button.
      router.initialNavigation();
      await fixture.whenStable();
      // One request for the header and the All tab: they share a cache entry.
      gyro.expectOne(tasksApi.list, allTasks).flush([...tasks]);
      await open('/?status=open');
      gyro.expectOne(tasksApi.list, 'open').flush([second, third]);
      await open('/?status=done');
      gyro.expectOne(tasksApi.list, 'done').flush([first]);
      await settle();
      gyro.verify();
      return { gyro, page, open, settle };
    }

    it('go back to the tab before with the back button, while the header counts every task', async () => {
      const { gyro, page, settle } = await visitEveryTab();
      expect(page.currentTab()).toBe('Done');
      expect(page.titles()).toEqual([first.title]);
      expect(page.counts()).toEqual(['2', '1']);

      TestBed.inject(Location).back();

      await settle();
      expect(page.currentTab()).toBe('Open');
      expect(page.titles()).toEqual([second.title, third.title]);
      expect(page.counts()).toEqual(['2', '1']);
      gyro.verify();
    });

    it.each(['saved', 'failed'] as const)(
      'move a task marked done from Open to Done while the save is pending, whether it is then %s',
      async (outcome) => {
        const { gyro, page, open, settle } = await visitEveryTab();
        await open('/tasks/2');
        gyro.expectOne(tasksApi.byId, '2').flush(second);
        await settle();

        page.click('Mark done');
        const save = gyro.expectOne(tasksApi.update, { id: '2', status: 'done' });
        await open('/?status=open');
        expect(page.titles()).toEqual([third.title]);
        await open('/?status=done');
        expect(page.titles()).toEqual([first.title, second.title]);
        expect(page.counts()).toEqual(['1', '2']);
        gyro.verify();

        const saved = outcome === 'saved';
        const done: Task = { ...second, status: 'done', version: 2 };
        if (saved) save.flush(done);
        else save.error(new Error('Server error'));
        const doneTitles = saved ? [first.title, second.title] : [first.title];
        await settle();
        expect(page.titles()).toEqual(doneTitles);
        // The refetches of the lists on screen bring the same tasks in the same order.
        gyro.expectOne(tasksApi.list, 'done').flush(saved ? [first, done] : [first]);
        gyro.expectOne(tasksApi.list, allTasks).flush(saved ? [first, done, third] : [...tasks]);
        await settle();
        expect(page.titles()).toEqual(doneTitles);
        expect(page.counts()).toEqual(saved ? ['1', '2'] : ['2', '1']);

        // Shown from the cache at once, before its own refetch answers.
        await open('/?status=open');
        expect(page.titles()).toEqual(saved ? [third.title] : [second.title, third.title]);
        gyro.expectOne(tasksApi.list, 'open');
        gyro.verify();
      },
    );

    it('all follow a WebSocket push with zero extra GETs', async () => {
      const { gyro, page, open, settle } = await visitEveryTab();

      gyro.channel(tasksWsChannel).emit({
        type: 'task:updated',
        task: { ...second, title: 'Pushed', status: 'done', version: 2 },
      });
      await settle();

      expect(page.titles()).toEqual([first.title, 'Pushed']);
      expect(page.counts()).toEqual(['1', '2']);
      await open('/?status=open');
      expect(page.titles()).toEqual([third.title]);
      await open('/');
      expect(page.titles()).toEqual([first.title, 'Pushed', third.title]);
      gyro.verify();
    });
  });

  /** Mounts the app with the seed tasks and returns ways to reach the buttons of one toolbar group. */
  function mountToolbarGroup(group: 'Saves' | 'Pages') {
    TestBed.configureTestingModule({
      providers: [...appConfig.providers, provideGyroTesting(stub(tasksApi.list, [...tasks]))],
    });
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const element: HTMLElement = fixture.nativeElement;
    const button = (label: string) => {
      const found = [...element.querySelectorAll(`[aria-label="${group}"] button`)].find(
        (candidate) => candidate.textContent?.trim() === label,
      );
      if (!(found instanceof HTMLButtonElement)) throw new Error(`Expected button "${label}"`);
      return found;
    };
    return { fixture, element, button, gyro: TestBed.inject(GyroTestingController) };
  }

  describe('Saves toolbar group', () => {
    const mountToolbar = () => mountToolbarGroup('Saves');

    it('turns slow saves on and off, showing the setting the server confirmed', async () => {
      const { fixture, button, gyro } = mountToolbar();
      const pressed = () => button('Slow saves').getAttribute('aria-pressed');
      expect(pressed()).toBe('false');

      button('Slow saves').click();
      gyro.expectOne(tasksApi.setSlowSaves, { enabled: true }).flush({ enabled: true });
      await vi.waitFor(async () => {
        await fixture.whenStable();
        expect(pressed()).toBe('true');
        expect(button('Slow saves').disabled).toBe(false);
      });

      button('Slow saves').click();
      gyro.expectOne(tasksApi.setSlowSaves, { enabled: false }).flush({ enabled: false });
      await vi.waitFor(async () => {
        await fixture.whenStable();
        expect(pressed()).toBe('false');
      });
      gyro.verify();
    });

    it('asks the server to fail the next save', () => {
      const { button, gyro } = mountToolbar();

      button('Fail next save').click();

      gyro.expectOne(tasksApi.failNextSave).flush(null);
      gyro.verify();
    });

    it.each([
      {
        label: 'Slow saves',
        fail: (gyro: GyroTestingController) =>
          gyro.expectOne(tasksApi.setSlowSaves, { enabled: true }).error(new Error('Down')),
      },
      {
        label: 'Fail next save',
        fail: (gyro: GyroTestingController) =>
          gyro.expectOne(tasksApi.failNextSave).error(new Error('Down')),
      },
    ])('shows an error when "$label" cannot reach the server', async ({ label, fail }) => {
      const { fixture, element, button, gyro } = mountToolbar();

      button(label).click();
      fail(gyro);

      await vi.waitFor(async () => {
        await fixture.whenStable();
        expect(element.querySelector('[role="alert"]')?.textContent).toContain(
          'Could not change how saves behave',
        );
      });
      expect(button('Slow saves').getAttribute('aria-pressed')).toBe('false');
    });
  });

  describe('Pages toolbar group', () => {
    const mountToolbar = () => mountToolbarGroup('Pages');

    it('adds 100 tasks, which reach the list and the header count with no reload', async () => {
      const { fixture, element, button, gyro } = mountToolbar();
      await TestBed.inject(Router).navigateByUrl('/');
      await fixture.whenStable();
      expect(element.querySelectorAll('li')).toHaveLength(tasks.length);
      const added = Array.from({ length: 100 }, (_, index): Task => ({
        ...tasks[1],
        id: String(index + 4),
        title: `Task ${index + 4}`,
      }));
      gyro.clearStub(tasksApi.list);

      button('Add 100 tasks').click();
      gyro.expectOne(tasksApi.addTasks, { count: 100 }).flush(null);
      await vi.waitFor(() => gyro.expectOne(tasksApi.list).flush([...tasks, ...added]));

      await vi.waitFor(async () => {
        await fixture.whenStable();
        expect(element.querySelectorAll('li')).toHaveLength(103);
        expect(element.querySelector('[data-status-count="open"]')?.textContent).toBe('102');
      });
      gyro.verify();
    });

    it('turns slow pages on and off, showing the setting the server confirmed', async () => {
      const { fixture, button, gyro } = mountToolbar();
      const pressed = () => button('Slow pages').getAttribute('aria-pressed');
      expect(pressed()).toBe('false');

      button('Slow pages').click();
      gyro.expectOne(tasksApi.setSlowPages, { enabled: true }).flush({ enabled: true });
      await vi.waitFor(async () => {
        await fixture.whenStable();
        expect(pressed()).toBe('true');
        expect(button('Slow pages').disabled).toBe(false);
      });

      button('Slow pages').click();
      gyro.expectOne(tasksApi.setSlowPages, { enabled: false }).flush({ enabled: false });
      await vi.waitFor(async () => {
        await fixture.whenStable();
        expect(pressed()).toBe('false');
      });
      gyro.verify();
    });

    it('asks the server to fail the next page', () => {
      const { button, gyro } = mountToolbar();

      button('Fail next page').click();

      gyro.expectOne(tasksApi.failNextPage).flush(null);
      gyro.verify();
    });

    it.each([
      {
        label: 'Add 100 tasks',
        fail: (gyro: GyroTestingController) =>
          gyro.expectOne(tasksApi.addTasks, { count: 100 }).error(new Error('Down')),
        message: 'Could not add tasks',
      },
      {
        label: 'Slow pages',
        fail: (gyro: GyroTestingController) =>
          gyro.expectOne(tasksApi.setSlowPages, { enabled: true }).error(new Error('Down')),
        message: 'Could not change how pages load',
      },
      {
        label: 'Fail next page',
        fail: (gyro: GyroTestingController) =>
          gyro.expectOne(tasksApi.failNextPage).error(new Error('Down')),
        message: 'Could not change how pages load',
      },
    ])('shows an error when "$label" cannot reach the server', async ({ label, fail, message }) => {
      const { fixture, element, button, gyro } = mountToolbar();

      button(label).click();
      fail(gyro);

      await vi.waitFor(async () => {
        await fixture.whenStable();
        expect(element.querySelector('[role="alert"]')?.textContent).toContain(message);
      });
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

  it('shows the task feed at /feed', async () => {
    TestBed.configureTestingModule({ providers: [...appConfig.providers, provideGyroTesting()] });
    const harness = await RouterTestingHarness.create();

    await harness.navigateByUrl('/feed', TaskFeed);
  });

  it('shows the task table at /table, with the page bound from the URL', async () => {
    TestBed.configureTestingModule({ providers: [...appConfig.providers, provideGyroTesting()] });
    const harness = await RouterTestingHarness.create();

    const table = await harness.navigateByUrl('/table?page=2', TaskTable);

    expect(table.page()).toBe(2);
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
