import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, input } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { tasks as seed, type Task } from '@gyro/mocks';
import { defineQuery, injectGyro, injectPaginatedQuery, injectQuery, provideGyro } from 'ng-gyro';
import { GyroTestingController, provideGyroTesting } from 'ng-gyro/testing';
import { taskTags } from './task-tags';
import * as tasks from './tasks.api';
import { tasksSseChannel, tasksWsChannel } from './tasks.channels';

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

@Component({
  template: '',
})
class TaskViewHost {
  readonly id = input('2');
  readonly list = injectQuery(tasks.list, () => undefined);
  readonly detail = injectQuery(tasks.byId, this.id);
}

/** Shows the open tasks, or the done ones once `status` changes. */
@Component({ template: '' })
class FilteredListHost {
  readonly status = input<Task['status']>('open');
  readonly list = injectQuery(tasks.list, this.status);
}

class FakeEventSource extends EventTarget {
  static instances: FakeEventSource[] = [];
  closed = false;

  constructor(readonly url: string) {
    super();
    FakeEventSource.instances.push(this);
  }

  close(): void {
    this.closed = true;
  }
}

class FakeWebSocket extends EventTarget {
  static instances: FakeWebSocket[] = [];
  closed = false;

  constructor(readonly url: string | URL) {
    super();
    FakeWebSocket.instances.push(this);
  }

  close(): void {
    this.closed = true;
  }
}

describe('tasksSseChannel', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    FakeEventSource.instances = [];
  });

  it('maps emitted task change events to tag invalidation for list and detail queries via GyroTestingController', async () => {
    vi.useFakeTimers();
    TestBed.configureTestingModule({
      providers: [provideGyro({ channels: [tasksSseChannel] }), provideGyroTesting()],
    });
    const gyro = TestBed.inject(GyroTestingController);
    const fixture = TestBed.createComponent(TaskViewHost);
    fixture.detectChanges();

    gyro.expectOne(tasks.list).flush([...seed]);
    gyro.expectOne(tasks.byId, '2').flush(seed[1]);
    await Promise.resolve();

    const sse = gyro.channel(tasksSseChannel);
    expect(sse.connected).toBe(true);
    sse.emit({ taskId: '2' });

    await vi.advanceTimersByTimeAsync(50);

    const updated: Task = { ...seed[1], title: 'SSE refreshed', status: 'done', version: 2 };
    gyro.expectOne(tasks.list).flush(seed.map((t) => (t.id === updated.id ? updated : t)));
    gyro.expectOne(tasks.byId, '2').flush(updated);
    await Promise.resolve();

    expect(fixture.componentInstance.detail.data()).toEqual(updated);
    expect(fixture.componentInstance.list.data()?.[1]).toEqual(updated);
    gyro.verify();
  });

  it('refreshes every cached list on a task change: a shown one at once, any other when next shown', async () => {
    vi.useFakeTimers();
    TestBed.configureTestingModule({
      providers: [provideGyro({ channels: [tasksSseChannel] }), provideGyroTesting()],
    });
    const gyro = TestBed.inject(GyroTestingController);
    const handle = TestBed.runInInjectionContext(() => injectGyro());
    handle.setQueryData(tasks.list, 'open', [seed[1], seed[2]]);
    handle.setQueryData(tasks.list, 'done', [seed[0]]);
    const fixture = TestBed.createComponent(FilteredListHost);
    fixture.detectChanges();

    gyro.channel(tasksSseChannel).emit({ taskId: '2' });
    await vi.advanceTimersByTimeAsync(50);
    gyro.expectOne(tasks.list, 'open').flush([seed[2]]);
    gyro.verify();

    fixture.componentRef.setInput('status', 'done');
    fixture.detectChanges();
    gyro.expectOne(tasks.list, 'done');
    gyro.verify();
  });

  it('connects EventSource to /api/events, ignores initial open, reconnects on subsequent open, and cleans up on reset', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('EventSource', FakeEventSource);
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideGyro({ channels: [tasksSseChannel] }),
      ],
    });
    const httpTesting = TestBed.inject(HttpTestingController);

    const fixture = TestBed.createComponent(TaskViewHost);
    fixture.detectChanges();

    expect(FakeEventSource.instances).toHaveLength(1);
    const source = FakeEventSource.instances[0];
    expect(source.url).toBe('/api/events');

    httpTesting.expectOne('/api/tasks').flush([...seed]);
    httpTesting.expectOne('/api/tasks/2').flush(seed[1]);
    await flushMicrotasks();

    // First open does not trigger a catch-up refetch.
    source.dispatchEvent(new Event('open'));
    await vi.advanceTimersByTimeAsync(100);
    httpTesting.verify();

    // Malformed payload is logged and ignored.
    source.dispatchEvent(new MessageEvent('task:changed', { data: 'not-json' }));
    expect(errorSpy).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(100);
    httpTesting.verify();

    // Valid SSE event triggers coalesced invalidation.
    const sseUpdated: Task = { ...seed[1], title: 'From SSE', version: 2 };
    source.dispatchEvent(
      new MessageEvent('task:changed', { data: JSON.stringify({ taskId: '2' }) }),
    );
    await vi.advanceTimersByTimeAsync(50);
    httpTesting.expectOne('/api/tasks').flush([seed[0], sseUpdated, seed[2]]);
    httpTesting.expectOne('/api/tasks/2').flush(sseUpdated);
    await flushMicrotasks();
    expect(fixture.componentInstance.detail.data()).toEqual(sseUpdated);

    // Subsequent open after drop signals reconnect() and refreshes active queries.
    const recovered: Task = { ...seed[1], title: 'Recovered', version: 3 };
    source.dispatchEvent(new Event('open'));
    await vi.advanceTimersByTimeAsync(50);
    httpTesting.expectOne('/api/tasks').flush([seed[0], recovered, seed[2]]);
    httpTesting.expectOne('/api/tasks/2').flush(recovered);
    await flushMicrotasks();
    expect(fixture.componentInstance.detail.data()).toEqual(recovered);

    // Reset disconnects and closes EventSource.
    const handle = TestBed.runInInjectionContext(() => injectGyro());
    handle.reset();
    expect(source.closed).toBe(true);
    httpTesting.verify();
    errorSpy.mockRestore();
  });
});

describe('tasksWsChannel', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    FakeWebSocket.instances = [];
  });

  it('updates the cached detail and list from a push with zero extra GET refetches', async () => {
    TestBed.configureTestingModule({
      providers: [provideGyro({ channels: [tasksWsChannel] }), provideGyroTesting()],
    });
    const gyro = TestBed.inject(GyroTestingController);

    const fixture = TestBed.createComponent(TaskViewHost);
    fixture.detectChanges();
    gyro.expectOne(tasks.list).flush([...seed]);
    gyro.expectOne(tasks.byId, '2').flush(seed[1]);
    await Promise.resolve();

    const pushed: Task = {
      ...seed[1],
      title: 'Pushed over WS',
      status: 'done',
      version: 2,
    };
    const ws = gyro.channel(tasksWsChannel);
    ws.emit({ type: 'task:updated', task: pushed });

    expect(fixture.componentInstance.detail.data()).toEqual(pushed);
    expect(fixture.componentInstance.list.data()).toEqual([seed[0], pushed, seed[2]]);

    // A task the list does not hold yet is added to it, and leaves the other task's detail alone.
    const created: Task = { ...seed[1], id: '99', title: 'New over WS' };
    ws.emit({ type: 'task:updated', task: created });

    expect(fixture.componentInstance.detail.data()).toEqual(pushed);
    expect(fixture.componentInstance.list.data()).toEqual([seed[0], pushed, seed[2], created]);
    gyro.verify();
  });

  it('moves a pushed task between the cached lists with zero extra GET refetches', () => {
    TestBed.configureTestingModule({
      providers: [provideGyro({ channels: [tasksWsChannel] }), provideGyroTesting()],
    });
    const gyro = TestBed.inject(GyroTestingController);
    const handle = TestBed.runInInjectionContext(() => injectGyro());
    handle.setQueryData(tasks.list, undefined, [...seed]);
    handle.setQueryData(tasks.list, 'open', [seed[1], seed[2]]);
    handle.setQueryData(tasks.list, 'done', [seed[0]]);
    // A subscribed query is what connects the channel.
    TestBed.createComponent(FilteredListHost).detectChanges();
    const cached = () =>
      ([undefined, 'open', 'done'] as const).map((status) =>
        handle.getQueryData(tasks.list, status),
      );

    const done: Task = { ...seed[1], title: 'Pushed done', status: 'done', version: 2 };
    gyro.channel(tasksWsChannel).emit({ type: 'task:updated', task: done });
    expect(cached()).toEqual([[seed[0], done, seed[2]], [seed[2]], [seed[0], done]]);

    const reopened: Task = { ...done, status: 'open', version: 3 };
    gyro.channel(tasksWsChannel).emit({ type: 'task:updated', task: reopened });
    expect(cached()).toEqual([[seed[0], reopened, seed[2]], [reopened, seed[2]], [seed[0]]]);
    gyro.verify();
  });

  it('replaces a pushed task in its place in the feed and the table with zero extra GET requests, and adds one to neither', async () => {
    @Component({ template: '' })
    class PagedViewsHost {
      readonly feed = injectPaginatedQuery(tasks.feed);
      readonly table = injectQuery(tasks.page, () => 1);
    }
    vi.stubGlobal('WebSocket', FakeWebSocket);
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideGyro({ channels: [tasksWsChannel] }),
      ],
    });
    const httpTesting = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(PagedViewsHost);
    fixture.detectChanges();
    const { feed, table } = fixture.componentInstance;
    const [first, second, third] = seed;
    const page = { items: [third, second, first], total: 3 };
    httpTesting.expectOne('/api/tasks?skip=0&take=20').flush(page);
    httpTesting.expectOne('/api/tasks?skip=0&take=10').flush(page);
    await vi.waitFor(() => expect([feed.status(), table.status()]).toEqual(['success', 'success']));
    const push = (task: Task) =>
      FakeWebSocket.instances[0].dispatchEvent(
        new MessageEvent('message', { data: JSON.stringify({ type: 'task:updated', task }) }),
      );

    const pushed: Task = { ...second, title: 'Pushed over WS', status: 'done', version: 2 };
    push(pushed);
    expect(feed.data()).toEqual([third, pushed, first]);
    expect(table.data()).toEqual({ items: [third, pushed, first], total: 3 });

    // It may belong to a page that is not loaded, so neither can tell where it goes.
    const before = [feed.data(), table.data()];
    push({ ...second, id: '99' });
    expect(feed.data()).toBe(before[0]);
    expect(table.data()).toBe(before[1]);
    httpTesting.verify();
  });

  it("updates any cached query carrying the pushed task's Typed Tag", async () => {
    const preview = defineQuery({
      handler: async (id: string): Promise<Task> => ({ ...seed[1], id }),
      tags: (id) => [taskTags.byId(id)],
    });
    TestBed.configureTestingModule({
      providers: [provideGyro({ channels: [tasksWsChannel] }), provideGyroTesting()],
    });
    const gyro = TestBed.inject(GyroTestingController);
    const handle = TestBed.runInInjectionContext(() => injectGyro());
    const fixture = TestBed.createComponent(TaskViewHost);
    fixture.detectChanges();
    handle.setQueryData(preview, '2', seed[1]);
    handle.setQueryData(preview, '1', seed[0]);

    const pushed: Task = { ...seed[1], title: 'Pushed over WS', version: 2 };
    gyro.channel(tasksWsChannel).emit({ type: 'task:updated', task: pushed });

    expect(handle.getQueryData(preview, '2')).toEqual(pushed);
    expect(handle.getQueryData(preview, '1')).toEqual(seed[0]);
  });

  it('updates the cached detail only, creating no entry for an uncached list or detail', async () => {
    @Component({ selector: 'app-detail-only-host', template: '' })
    class DetailOnlyHost {
      readonly detail = injectQuery(tasks.byId, () => '2');
    }

    TestBed.configureTestingModule({
      providers: [provideGyro({ channels: [tasksWsChannel] }), provideGyroTesting()],
    });
    const gyro = TestBed.inject(GyroTestingController);
    const fixture = TestBed.createComponent(DetailOnlyHost);
    fixture.detectChanges();
    gyro.expectOne(tasks.byId, '2').flush(seed[1]);
    await flushMicrotasks();

    const pushed: Task = { ...seed[1], title: 'Detail only push', status: 'done', version: 2 };
    gyro.channel(tasksWsChannel).emit({ type: 'task:updated', task: pushed });

    expect(fixture.componentInstance.detail.data()).toEqual(pushed);

    // Mounting tasks.list now must still fetch, as the push created no entry for it.
    @Component({ selector: 'app-list-only-host', template: '' })
    class ListOnlyHost {
      readonly list = injectQuery(tasks.list, () => undefined);
    }
    const listFixture = TestBed.createComponent(ListOnlyHost);
    listFixture.detectChanges();
    gyro.expectOne(tasks.list).flush([...seed]);

    // Nor does a push for a task whose detail was never opened.
    gyro.channel(tasksWsChannel).emit({ type: 'task:updated', task: { ...pushed, id: '1' } });
    const otherFixture = TestBed.createComponent(TaskViewHost);
    otherFixture.componentRef.setInput('id', '1');
    otherFixture.detectChanges();
    gyro.expectOne(tasks.byId, '1').flush(seed[0]);
    gyro.verify();
  });

  it('connects WebSocket to /ws/updates, applies pushed tasks synchronously, logs invalid payloads, and closes on reset', async () => {
    vi.stubGlobal('WebSocket', FakeWebSocket);
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideGyro({ channels: [tasksWsChannel] }),
      ],
    });
    const httpTesting = TestBed.inject(HttpTestingController);

    const fixture = TestBed.createComponent(TaskViewHost);
    fixture.detectChanges();

    expect(FakeWebSocket.instances).toHaveLength(1);
    const socket = FakeWebSocket.instances[0];
    expect(String(socket.url)).toMatch(/^wss?:\/\/.*\/ws\/updates$/);

    httpTesting.expectOne('/api/tasks').flush([...seed]);
    httpTesting.expectOne('/api/tasks/2').flush(seed[1]);
    await flushMicrotasks();

    // Malformed payload is logged and ignored.
    socket.dispatchEvent(new MessageEvent('message', { data: '{bad' }));
    expect(errorSpy).toHaveBeenCalledTimes(1);

    // Valid push updates both queries synchronously with zero HTTP requests.
    const pushed: Task = {
      ...seed[1],
      title: 'Direct WS push',
      status: 'done',
      version: 2,
    };
    socket.dispatchEvent(
      new MessageEvent('message', {
        data: JSON.stringify({ type: 'task:updated', task: pushed }),
      }),
    );

    expect(fixture.componentInstance.detail.data()).toEqual(pushed);
    expect(fixture.componentInstance.list.data()?.[1]).toEqual(pushed);
    httpTesting.verify();

    const handle = TestBed.runInInjectionContext(() => injectGyro());
    handle.reset();
    expect(socket.closed).toBe(true);
    errorSpy.mockRestore();
  });
});
