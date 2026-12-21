import { Component, PLATFORM_ID, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { type GyroHandle, injectGyro } from './inject-gyro';
import { injectQuery, SKIP } from './inject-query';
import { defineQuery, type QueryDefinition, type QueryRef } from './query';
import { defineTag, type Tag } from './tag';

interface Task {
  id: string;
  title: string;
}

/** A promise the test settles by hand, to observe state while a fetch runs. */
function deferred<T>() {
  // Safe: the Promise executor runs synchronously, so `resolve` and `reject` are assigned before return.
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Builds a zero-arg query whose handler creates a controllable deferred per call. */
function queuedQuery<TData>(tags: readonly Tag[] = []) {
  const calls: ReturnType<typeof deferred<TData>>[] = [];
  const signals: AbortSignal[] = [];
  const handler = vi.fn((_args: unknown, ctx: { signal: AbortSignal }) => {
    const call = deferred<TData>();
    calls.push(call);
    signals.push(ctx.signal);
    return call.promise;
  });
  return { query: defineQuery({ handler, tags }), handler, calls, signals };
}

/** Builds an args-taking query whose handler creates a controllable deferred per call. */
function queuedQueryByArgs<TArgs, TData>(tags?: (args: TArgs) => readonly Tag[]) {
  const calls: ReturnType<typeof deferred<TData>>[] = [];
  const signals: AbortSignal[] = [];
  const handler = vi.fn((_args: TArgs, ctx: { signal: AbortSignal }) => {
    const call = deferred<TData>();
    calls.push(call);
    signals.push(ctx.signal);
    return call.promise;
  });
  return { query: defineQuery({ handler, tags }), handler, calls, signals };
}

/** Mounts a host component reading `def` with reactive args, returning its fixture, ref and setter. */
function mountWithArgs<TArgs, TData>(
  def: QueryDefinition<TArgs, TData>,
  initial: NoInfer<TArgs> | typeof SKIP,
) {
  const args = signal<TArgs | typeof SKIP>(initial);
  @Component({ selector: 'lib-gyro-args-host', template: '' })
  class Host {
    readonly query = injectQuery(def, args);
  }
  const fixture = TestBed.createComponent(Host);
  fixture.detectChanges();
  const setArgs = (next: TArgs | typeof SKIP) => {
    args.set(next);
    fixture.detectChanges();
  };
  return { fixture, ref: fixture.componentInstance.query, setArgs };
}

/** Captures the five state signals of a `QueryRef` for concise assertions. */
function snapshot<TData>(ref: QueryRef<TData>) {
  return {
    status: ref.status(),
    data: ref.data(),
    error: ref.error(),
    isLoading: ref.isLoading(),
    isFetching: ref.isFetching(),
  };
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

describe('injectGyro().reset', () => {
  const tasksTag = defineTag('tasks');
  const taskByIdTag = defineTag((id: string) => `task:${id}`);

  it('drops all cached entries and clears the Tag Index for that root injector without affecting another root injector', async () => {
    const list = queuedQuery<Task[]>([tasksTag()]);
    const gyroFromFirstInjector = getGyro();
    const first = mount(list.query);
    list.calls[0].resolve([{ id: '1', title: 'injector-1' }]);
    await vi.waitFor(() => expect(first.ref.status()).toBe('success'));
    first.fixture.destroy();

    TestBed.resetTestingModule();
    const gyroFromSecondInjector = getGyro();
    const second = mount(list.query);
    list.calls[1].resolve([{ id: '1', title: 'injector-2' }]);
    await vi.waitFor(() => expect(second.ref.status()).toBe('success'));

    gyroFromFirstInjector.reset();

    // First injector's Tag Index is empty: invalidating its tag triggers nothing.
    gyroFromFirstInjector.invalidate(tasksTag());
    expect(list.handler).toHaveBeenCalledTimes(2);

    // Second injector's cache and Tag Index are unaffected.
    expect(second.ref.data()).toEqual([{ id: '1', title: 'injector-2' }]);
    expect(second.ref.status()).toBe('success');
    gyroFromSecondInjector.invalidate(tasksTag());
    expect(list.handler).toHaveBeenCalledTimes(3);
    expect(second.ref.isFetching()).toBe(true);
  });

  it('aborts every in-flight query fetch and ignores late settlements so they never repopulate the cache', async () => {
    const list = queuedQuery<Task[]>([tasksTag()]);
    const detail = queuedQueryByArgs<string, Task>((id) => [taskByIdTag(id)]);

    const listHost = mount(list.query);
    const detailHost = mountWithArgs(detail.query, '1');

    expect(list.signals[0].aborted).toBe(false);
    expect(detail.signals[0].aborted).toBe(false);

    getGyro().reset();

    expect(list.signals[0].aborted).toBe(true);
    expect(detail.signals[0].aborted).toBe(true);

    // Late resolve and late reject from aborted fetches must not repopulate the cache.
    list.calls[0].resolve([{ id: '1', title: 'stale-from-aborted' }]);
    detail.calls[0].reject(new Error('late-abort-error'));
    await new Promise((settled) => setTimeout(settled));

    expect(snapshot(listHost.ref)).toEqual({
      status: 'idle',
      data: undefined,
      error: undefined,
      isLoading: false,
      isFetching: false,
    });
    expect(snapshot(detailHost.ref)).toEqual({
      status: 'idle',
      data: undefined,
      error: undefined,
      isLoading: false,
      isFetching: false,
    });

    // Mounting fresh components fetches cleanly into the new cache rather than seeing stale data.
    const freshList = mount(list.query);
    const freshDetail = mountWithArgs(detail.query, '1');
    expect(list.handler).toHaveBeenCalledTimes(2);
    expect(detail.handler).toHaveBeenCalledTimes(2);
    expect(freshList.ref.data()).toBeUndefined();
    expect(freshDetail.ref.error()).toBeUndefined();
    expect(freshList.ref.status()).toBe('pending');
    expect(freshDetail.ref.status()).toBe('pending');
  });

  it('resets mounted QueryRefs to idle with empty state and does not automatically refetch', async () => {
    const list = queuedQuery<Task[]>([tasksTag()]);
    const failing = queuedQuery<Task[]>([tasksTag()]);

    const okHost = mount(list.query);
    const errHost = mount(failing.query);

    list.calls[0].resolve([{ id: '1', title: 'v1' }]);
    failing.calls[0].reject(new Error('boom'));
    await vi.waitFor(() => expect(okHost.ref.status()).toBe('success'));
    await vi.waitFor(() => expect(errHost.ref.status()).toBe('error'));

    getGyro().reset();
    okHost.fixture.detectChanges();
    errHost.fixture.detectChanges();
    await new Promise((settled) => setTimeout(settled));

    expect(snapshot(okHost.ref)).toEqual({
      status: 'idle',
      data: undefined,
      error: undefined,
      isLoading: false,
      isFetching: false,
    });
    expect(snapshot(errHost.ref)).toEqual({
      status: 'idle',
      data: undefined,
      error: undefined,
      isLoading: false,
      isFetching: false,
    });
    expect(list.handler).toHaveBeenCalledTimes(1);
    expect(failing.handler).toHaveBeenCalledTimes(1);
  });

  it('lets a newly mounted query fetch fresh data into the new cache after reset', async () => {
    const list = queuedQuery<Task[]>([tasksTag()]);
    const first = mount(list.query);
    list.calls[0].resolve([{ id: '1', title: 'before-reset' }]);
    await vi.waitFor(() => expect(first.ref.status()).toBe('success'));

    getGyro().reset();

    const second = mount(list.query);
    expect(list.handler).toHaveBeenCalledTimes(2);
    expect(second.ref.status()).toBe('pending');
    expect(second.ref.isLoading()).toBe(true);

    list.calls[1].resolve([{ id: '1', title: 'after-reset' }]);
    await vi.waitFor(() => expect(second.ref.data()).toEqual([{ id: '1', title: 'after-reset' }]));
    expect(second.ref.status()).toBe('success');
    // The pre-reset ref remains detached in idle.
    expect(first.ref.status()).toBe('idle');
  });

  it('re-attaches a mounted query and fetches fresh data when its args change after reset', async () => {
    const detail = queuedQueryByArgs<string, Task>((id) => [taskByIdTag(id)]);
    const { ref, setArgs } = mountWithArgs(detail.query, '1');
    detail.calls[0].resolve({ id: '1', title: 'task-1' });
    await vi.waitFor(() => expect(ref.status()).toBe('success'));

    getGyro().reset();
    expect(ref.status()).toBe('idle');

    setArgs('2');
    expect(detail.handler).toHaveBeenCalledTimes(2);
    expect(ref.status()).toBe('pending');
    expect(ref.isLoading()).toBe(true);

    detail.calls[1].resolve({ id: '2', title: 'task-2' });
    await vi.waitFor(() => expect(ref.data()).toEqual({ id: '2', title: 'task-2' }));
    expect(ref.status()).toBe('success');
  });

  it('re-attaches a mounted query and fetches fresh data when ref.invalidate() is called after reset, while keeping SKIP idle', async () => {
    const list = queuedQuery<Task[]>([tasksTag()]);
    const skipped = queuedQueryByArgs<string, Task>((id) => [taskByIdTag(id)]);
    const listHost = mount(list.query);
    const skippedHost = mountWithArgs(skipped.query, SKIP);

    list.calls[0].resolve([{ id: '1', title: 'v1' }]);
    await vi.waitFor(() => expect(listHost.ref.status()).toBe('success'));

    getGyro().reset();
    expect(listHost.ref.status()).toBe('idle');

    listHost.ref.invalidate();
    skippedHost.ref.invalidate();

    expect(list.handler).toHaveBeenCalledTimes(2);
    expect(listHost.ref.status()).toBe('pending');
    expect(listHost.ref.isLoading()).toBe(true);
    expect(listHost.ref.isFetching()).toBe(true);
    expect(skipped.handler).not.toHaveBeenCalled();
    expect(skippedHost.ref.status()).toBe('idle');

    list.calls[1].resolve([{ id: '1', title: 'v2' }]);
    await vi.waitFor(() => expect(listHost.ref.data()).toEqual([{ id: '1', title: 'v2' }]));
    expect(listHost.ref.status()).toBe('success');
    expect(listHost.ref.isFetching()).toBe(false);
  });

  it('monotonically advances across repeated resets so recovered refs detach again on subsequent resets', async () => {
    const list = queuedQuery<Task[]>([tasksTag()]);
    const { ref } = mount(list.query);
    list.calls[0].resolve([{ id: '1', title: 'epoch-0' }]);
    await vi.waitFor(() => expect(ref.status()).toBe('success'));

    const gyro = getGyro();
    gyro.reset();
    expect(ref.status()).toBe('idle');

    ref.invalidate();
    list.calls[1].resolve([{ id: '1', title: 'epoch-1' }]);
    await vi.waitFor(() => expect(ref.data()).toEqual([{ id: '1', title: 'epoch-1' }]));

    gyro.reset();
    expect(snapshot(ref)).toEqual({
      status: 'idle',
      data: undefined,
      error: undefined,
      isLoading: false,
      isFetching: false,
    });
    expect(list.handler).toHaveBeenCalledTimes(2);
  });

  it('is safe to call when the cache is already empty', () => {
    const gyro = getGyro();
    expect(() => {
      gyro.reset();
      gyro.reset();
    }).not.toThrow();
  });

  it('is safe to call on the server platform and resets mounted refs to idle without firing network work', async () => {
    TestBed.configureTestingModule({ providers: [{ provide: PLATFORM_ID, useValue: 'server' }] });
    const list = queuedQuery<Task[]>([tasksTag()]);
    const { fixture, ref } = mount(list.query);

    expect(ref.status()).toBe('pending');

    expect(() => getGyro().reset()).not.toThrow();
    fixture.detectChanges();
    await fixture.whenStable();

    expect(snapshot(ref)).toEqual({
      status: 'idle',
      data: undefined,
      error: undefined,
      isLoading: false,
      isFetching: false,
    });
    expect(list.handler).not.toHaveBeenCalled();
  });
});
