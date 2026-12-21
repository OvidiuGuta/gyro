import { Component, PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { type GyroHandle, injectGyro } from './inject-gyro';
import { injectQuery } from './inject-query';
import { defineQuery, type QueryDefinition } from './query';
import { defineTag, type Tag } from './tag';

interface Task {
  id: string;
  title: string;
}

/** A promise the test settles by hand, to observe state while a fetch runs. */
function deferred<T>() {
  // Safe: the Promise executor runs synchronously, so `resolve` is assigned before it is returned.
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => (resolve = res));
  return { promise, resolve };
}

/** Builds a zero-arg query whose handler creates a controllable deferred per call. */
function queuedQuery<TData>(tags: readonly Tag[]) {
  const calls: ReturnType<typeof deferred<TData>>[] = [];
  const handler = vi.fn(() => {
    const call = deferred<TData>();
    calls.push(call);
    return call.promise;
  });
  return { query: defineQuery({ handler, tags }), handler, calls };
}

/** Mounts a host component reading `def`, returning its fixture and ref. */
function mount<TData>(def: QueryDefinition<void, TData>) {
  @Component({ selector: 'lib-gyro-host', template: '' })
  class Host {
    readonly query = injectQuery(def);
  }
  const fixture = TestBed.createComponent(Host);
  fixture.detectChanges();
  return { fixture, ref: fixture.componentInstance.query };
}

/** Obtains a `GyroHandle` in the current TestBed root injector. */
function getGyro(): GyroHandle {
  return TestBed.runInInjectionContext(() => injectGyro());
}

describe('injectGyro().invalidate', () => {
  const tasksTag = defineTag('tasks');
  const taskByIdTag = defineTag((id: string) => `task:${id}`);
  const summaryTag = defineTag('summary');
  const unrelatedTag = defineTag('unrelated');

  it('refetches every currently subscribed entry carrying any of the given tags in one pass', async () => {
    const list = queuedQuery<Task[]>([tasksTag()]);
    const detail = queuedQuery<Task>([taskByIdTag('1')]);
    const other = queuedQuery<string>([unrelatedTag()]);

    const listHost = mount(list.query);
    const detailHost = mount(detail.query);
    const otherHost = mount(other.query);

    list.calls[0].resolve([{ id: '1', title: 'v1' }]);
    detail.calls[0].resolve({ id: '1', title: 'v1' });
    other.calls[0].resolve('stay');
    await vi.waitFor(() => expect(listHost.ref.status()).toBe('success'));
    await vi.waitFor(() => expect(detailHost.ref.status()).toBe('success'));
    await vi.waitFor(() => expect(otherHost.ref.status()).toBe('success'));

    getGyro().invalidate(tasksTag(), taskByIdTag('1'));

    expect(list.handler).toHaveBeenCalledTimes(2);
    expect(detail.handler).toHaveBeenCalledTimes(2);
    expect(other.handler).toHaveBeenCalledTimes(1);
    expect(listHost.ref.isFetching()).toBe(true);
    expect(detailHost.ref.isFetching()).toBe(true);
    expect(otherHost.ref.isFetching()).toBe(false);

    list.calls[1].resolve([{ id: '1', title: 'v2' }]);
    detail.calls[1].resolve({ id: '1', title: 'v2' });
    await vi.waitFor(() => expect(listHost.ref.data()).toEqual([{ id: '1', title: 'v2' }]));
    await vi.waitFor(() => expect(detailHost.ref.data()).toEqual({ id: '1', title: 'v2' }));
  });

  it('refetches an entry matched by multiple tags in the same call only once', async () => {
    const shared = queuedQuery<Task>([tasksTag(), taskByIdTag('1'), summaryTag()]);
    const { ref } = mount(shared.query);

    shared.calls[0].resolve({ id: '1', title: 'v1' });
    await vi.waitFor(() => expect(ref.status()).toBe('success'));

    getGyro().invalidate(tasksTag(), taskByIdTag('1'), summaryTag());

    expect(shared.handler).toHaveBeenCalledTimes(2);
    shared.calls[1].resolve({ id: '1', title: 'v2' });
    await vi.waitFor(() => expect(ref.data()).toEqual({ id: '1', title: 'v2' }));
  });

  it('marks an unsubscribed entry stale with zero background fetches, then refetches on next subscribe keeping prior data visible', async () => {
    const list = queuedQuery<Task[]>([tasksTag()]);
    const first = mount(list.query);

    list.calls[0].resolve([{ id: '1', title: 'v1' }]);
    await vi.waitFor(() => expect(first.ref.status()).toBe('success'));
    first.fixture.destroy();

    getGyro().invalidate(tasksTag());

    expect(list.handler).toHaveBeenCalledTimes(1);

    const second = mount(list.query);

    expect(list.handler).toHaveBeenCalledTimes(2);
    expect(second.ref.data()).toEqual([{ id: '1', title: 'v1' }]);
    expect(second.ref.isFetching()).toBe(true);
    expect(second.ref.isLoading()).toBe(false);

    list.calls[1].resolve([{ id: '1', title: 'v2' }]);
    await vi.waitFor(() => expect(second.ref.data()).toEqual([{ id: '1', title: 'v2' }]));
    expect(second.ref.isFetching()).toBe(false);
  });

  it('does not start a parallel request when invalidated in flight, and triggers one Trailing Refetch once the fetch settles', async () => {
    const list = queuedQuery<Task[]>([tasksTag()]);
    const { ref } = mount(list.query);

    expect(list.handler).toHaveBeenCalledTimes(1);

    getGyro().invalidate(tasksTag());

    expect(list.handler).toHaveBeenCalledTimes(1);

    list.calls[0].resolve([{ id: '1', title: 'stale-v1' }]);
    await vi.waitFor(() => expect(list.handler).toHaveBeenCalledTimes(2));
    expect(ref.data()).toEqual([{ id: '1', title: 'stale-v1' }]);
    expect(ref.isFetching()).toBe(true);
    expect(ref.isLoading()).toBe(false);

    list.calls[1].resolve([{ id: '1', title: 'fresh-v2' }]);
    await vi.waitFor(() => expect(ref.data()).toEqual([{ id: '1', title: 'fresh-v2' }]));
    expect(ref.isFetching()).toBe(false);
    expect(list.handler).toHaveBeenCalledTimes(2);
  });

  it('collapses multiple invalidations during one in-flight fetch into a single Trailing Refetch', async () => {
    const list = queuedQuery<Task[]>([tasksTag()]);
    const { ref } = mount(list.query);
    const gyro = getGyro();

    gyro.invalidate(tasksTag());
    gyro.invalidate(tasksTag());
    gyro.invalidate(tasksTag());

    expect(list.handler).toHaveBeenCalledTimes(1);

    list.calls[0].resolve([{ id: '1', title: 'v1' }]);
    await vi.waitFor(() => expect(list.handler).toHaveBeenCalledTimes(2));

    list.calls[1].resolve([{ id: '1', title: 'v2' }]);
    await vi.waitFor(() => expect(ref.data()).toEqual([{ id: '1', title: 'v2' }]));
    expect(ref.isFetching()).toBe(false);
    expect(list.handler).toHaveBeenCalledTimes(2);
  });

  it('skips a queued Trailing Refetch when the last subscriber leaves before settlement, keeping the entry stale for the next subscribe', async () => {
    const list = queuedQuery<Task[]>([tasksTag()]);
    const first = mount(list.query);

    getGyro().invalidate(tasksTag());
    first.fixture.destroy();

    list.calls[0].resolve([{ id: '1', title: 'v1' }]);
    await new Promise((settled) => setTimeout(settled));

    expect(list.handler).toHaveBeenCalledTimes(1);

    const second = mount(list.query);

    expect(list.handler).toHaveBeenCalledTimes(2);
    expect(second.ref.data()).toEqual([{ id: '1', title: 'v1' }]);
    expect(second.ref.isFetching()).toBe(true);
    expect(second.ref.isLoading()).toBe(false);

    list.calls[1].resolve([{ id: '1', title: 'v2' }]);
    await vi.waitFor(() => expect(second.ref.data()).toEqual([{ id: '1', title: 'v2' }]));
    expect(second.ref.isFetching()).toBe(false);
  });

  it('isolates tag invalidation per root injector', async () => {
    const list = queuedQuery<Task[]>([tasksTag()]);
    const gyroFromFirstInjector = getGyro();
    const first = mount(list.query);
    list.calls[0].resolve([{ id: '1', title: 'injector-1' }]);
    await vi.waitFor(() => expect(first.ref.status()).toBe('success'));

    TestBed.resetTestingModule();
    const gyroFromSecondInjector = getGyro();
    const second = mount(list.query);
    list.calls[1].resolve([{ id: '1', title: 'injector-2' }]);
    await vi.waitFor(() => expect(second.ref.status()).toBe('success'));

    gyroFromFirstInjector.invalidate(tasksTag());
    expect(list.handler).toHaveBeenCalledTimes(2);
    expect(second.ref.isFetching()).toBe(false);

    gyroFromSecondInjector.invalidate(tasksTag());
    expect(list.handler).toHaveBeenCalledTimes(3);
    expect(second.ref.isFetching()).toBe(true);
  });

  it('never fires network work on the server platform', async () => {
    TestBed.configureTestingModule({ providers: [{ provide: PLATFORM_ID, useValue: 'server' }] });
    const list = queuedQuery<Task[]>([tasksTag()]);
    const { fixture, ref } = mount(list.query);

    getGyro().invalidate(tasksTag());
    await fixture.whenStable();

    expect(list.handler).not.toHaveBeenCalled();
    expect(ref.isFetching()).toBe(false);
  });
});
