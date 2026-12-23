import { Component, effect, ErrorHandler, PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { type } from 'arktype';
import { provideGyro } from './config';
import { type GyroHandle, injectGyro } from './inject-gyro';
import { injectQuery, SKIP } from './inject-query';
import { defineQuery, type QueryRef } from './query';
import { deferred, mountQuery, mountWithArgs, queuedQuery, queuedQueryByArgs } from './spec-helpers';
import type { StandardSchemaV1 } from './standard-schema';
import { defineTag, invalidationOnly } from './tag';

interface Task {
  id: string;
  title: string;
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

    const listHost = mountQuery(list.query);
    const detailHost = mountQuery(detail.query);
    const otherHost = mountQuery(other.query);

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
    const { ref } = mountQuery(shared.query);

    shared.calls[0].resolve({ id: '1', title: 'v1' });
    await vi.waitFor(() => expect(ref.status()).toBe('success'));

    getGyro().invalidate(tasksTag(), taskByIdTag('1'), summaryTag());

    expect(shared.handler).toHaveBeenCalledTimes(2);
    shared.calls[1].resolve({ id: '1', title: 'v2' });
    await vi.waitFor(() => expect(ref.data()).toEqual({ id: '1', title: 'v2' }));
  });

  it('marks an unsubscribed entry stale with zero background fetches, then refetches on next subscribe keeping prior data visible', async () => {
    const list = queuedQuery<Task[]>([tasksTag()]);
    const first = mountQuery(list.query);

    list.calls[0].resolve([{ id: '1', title: 'v1' }]);
    await vi.waitFor(() => expect(first.ref.status()).toBe('success'));
    first.fixture.destroy();

    getGyro().invalidate(tasksTag());

    expect(list.handler).toHaveBeenCalledTimes(1);

    const second = mountQuery(list.query);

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
    const { ref } = mountQuery(list.query);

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
    const { ref } = mountQuery(list.query);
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
    const first = mountQuery(list.query);

    getGyro().invalidate(tasksTag());
    first.fixture.destroy();

    list.calls[0].resolve([{ id: '1', title: 'v1' }]);
    await new Promise((settled) => setTimeout(settled));

    expect(list.handler).toHaveBeenCalledTimes(1);

    const second = mountQuery(list.query);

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
    const first = mountQuery(list.query);
    list.calls[0].resolve([{ id: '1', title: 'injector-1' }]);
    await vi.waitFor(() => expect(first.ref.status()).toBe('success'));

    TestBed.resetTestingModule();
    const gyroFromSecondInjector = getGyro();
    const second = mountQuery(list.query);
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
    const { fixture, ref } = mountQuery(list.query);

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
    const first = mountQuery(list.query);
    list.calls[0].resolve([{ id: '1', title: 'injector-1' }]);
    await vi.waitFor(() => expect(first.ref.status()).toBe('success'));
    first.fixture.destroy();

    TestBed.resetTestingModule();
    const gyroFromSecondInjector = getGyro();
    const second = mountQuery(list.query);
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

    const listHost = mountQuery(list.query);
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
    const freshList = mountQuery(list.query);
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

    const okHost = mountQuery(list.query);
    const errHost = mountQuery(failing.query);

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
    const first = mountQuery(list.query);
    list.calls[0].resolve([{ id: '1', title: 'before-reset' }]);
    await vi.waitFor(() => expect(first.ref.status()).toBe('success'));

    getGyro().reset();

    const second = mountQuery(list.query);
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
    const listHost = mountQuery(list.query);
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
    const { ref } = mountQuery(list.query);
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
    const { fixture, ref } = mountQuery(list.query);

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

describe('injectGyro().setQueryData', () => {
  const tasksTag = defineTag('tasks');
  const taskByIdTag = defineTag((id: string) => `task:${id}`);
  const TaskSchema = type({ id: 'string', title: 'string', updatedAt: 'string.date.iso.parse' });

  it('infers args and data types for zero-arg, parameterized, and schema-validated queries', () => {
    const list = defineQuery({ handler: async (): Promise<Task[]> => [] });
    const byId = defineQuery({ handler: async (id: string): Promise<Task> => ({ id, title: '' }) });
    const validatedById = defineQuery({
      handler: async (id: string): Promise<unknown> => ({ id }),
      schema: TaskSchema,
    });
    const gyro = getGyro();

    // Compile-time inference and rejection checks (not executed so no side effects leak).
    void (() => {
      gyro.setQueryData(list, [{ id: '1', title: 'Direct' }]);
      gyro.setQueryData(byId, '1', { id: '1', title: 'Direct' });
      gyro.setQueryData(validatedById, '1', {
        id: '1',
        title: 'Parsed',
        updatedAt: new Date('2026-12-01T00:00:00.000Z'),
      });

      // @ts-expect-error zero-arg query rejects wrong value type
      gyro.setQueryData(list, 'not-a-task-list');
      // @ts-expect-error zero-arg query rejects an updater function
      gyro.setQueryData(list, () => [{ id: '1', title: 'Updater' }]);
      // @ts-expect-error parameterized query rejects an updater function
      gyro.setQueryData(byId, '1', () => ({ id: '1', title: 'Updater' }));
      // @ts-expect-error zero-arg query rejects extra args
      gyro.setQueryData(list, 'unexpected-arg', []);
      // @ts-expect-error parameterized query requires args
      gyro.setQueryData(byId, { id: '1', title: 'Missing args' });
      // @ts-expect-error parameterized query rejects wrong args type
      gyro.setQueryData(byId, 123, { id: '1', title: 'Wrong args' });
      // @ts-expect-error parameterized query rejects wrong value type
      gyro.setQueryData(byId, '1', { id: '1' });
      // @ts-expect-error schema-validated query expects schema output type (Date, not string)
      gyro.setQueryData(validatedById, '1', { id: '1', title: 'Wire', updatedAt: '2026-12-01' });
    });

    expect(typeof gyro.setQueryData).toBe('function');
  });

  it('updates mounted zero-arg subscribers synchronously with zero network refetches', async () => {
    const list = queuedQuery<Task[]>([tasksTag()]);
    const { ref } = mountQuery(list.query);

    list.calls[0].resolve([{ id: '1', title: 'v1' }]);
    await vi.waitFor(() => expect(ref.status()).toBe('success'));
    expect(list.handler).toHaveBeenCalledTimes(1);

    const gyro = getGyro();
    gyro.setQueryData(list.query, [{ id: '1', title: 'direct-v2' }]);

    expect(snapshot(ref)).toEqual({
      status: 'success',
      data: [{ id: '1', title: 'direct-v2' }],
      error: undefined,
      isLoading: false,
      isFetching: false,
    });
    expect(list.handler).toHaveBeenCalledTimes(1);
  });

  it('updates only the matching parameterized entry synchronously (including canonicalized object args) with zero refetches', async () => {
    interface Filter {
      status: string;
      owner: string;
      search?: string;
    }
    const filtered = queuedQueryByArgs<Filter, Task[]>((args) => [taskByIdTag(args.owner)]);
    const first = mountWithArgs(filtered.query, { status: 'open', owner: 'ana' });
    const other = mountWithArgs(filtered.query, { status: 'done', owner: 'bob' });

    filtered.calls[0].resolve([{ id: '1', title: 'ana-v1' }]);
    filtered.calls[1].resolve([{ id: '2', title: 'bob-v1' }]);
    await vi.waitFor(() => expect(first.ref.status()).toBe('success'));
    await vi.waitFor(() => expect(other.ref.status()).toBe('success'));

    const gyro = getGyro();
    // Different key order and undefined field must resolve to the exact same Cache Entry.
    gyro.setQueryData(filtered.query, { owner: 'ana', status: 'open', search: undefined }, [
      { id: '1', title: 'ana-v2' },
    ]);

    expect(first.ref.data()).toEqual([{ id: '1', title: 'ana-v2' }]);
    expect(other.ref.data()).toEqual([{ id: '2', title: 'bob-v1' }]);
    expect(filtered.handler).toHaveBeenCalledTimes(2);
  });

  it('seeds a cold entry so a subsequent subscriber reads it immediately with zero fetch', () => {
    const list = queuedQuery<Task[]>([tasksTag()]);
    const detail = queuedQueryByArgs<string, Task>((id) => [taskByIdTag(id)]);
    const gyro = getGyro();

    gyro.setQueryData(list.query, [{ id: '1', title: 'seeded-list' }]);
    gyro.setQueryData(detail.query, '42', { id: '42', title: 'seeded-detail' });

    const listHost = mountQuery(list.query);
    const detailHost = mountWithArgs(detail.query, '42');

    expect(snapshot(listHost.ref)).toEqual({
      status: 'success',
      data: [{ id: '1', title: 'seeded-list' }],
      error: undefined,
      isLoading: false,
      isFetching: false,
    });
    expect(snapshot(detailHost.ref)).toEqual({
      status: 'success',
      data: { id: '42', title: 'seeded-detail' },
      error: undefined,
      isLoading: false,
      isFetching: false,
    });
    expect(list.handler).not.toHaveBeenCalled();
    expect(detail.handler).not.toHaveBeenCalled();
  });

  it('registers seeded cold entries in the Tag Index so subsequent tag invalidation marks them stale', async () => {
    const detail = queuedQueryByArgs<string, Task>((id) => [taskByIdTag(id)]);
    const gyro = getGyro();

    gyro.setQueryData(detail.query, '1', { id: '1', title: 'seeded' });
    gyro.invalidate(taskByIdTag('1'));

    expect(detail.handler).not.toHaveBeenCalled();

    const { ref } = mountWithArgs(detail.query, '1');
    expect(ref.data()).toEqual({ id: '1', title: 'seeded' });
    expect(ref.isFetching()).toBe(true);
    expect(detail.handler).toHaveBeenCalledTimes(1);

    detail.calls[0].resolve({ id: '1', title: 'refetched' });
    await vi.waitFor(() => expect(ref.data()).toEqual({ id: '1', title: 'refetched' }));
  });

  it('subjects seeded cold entries to maxIdleEntries LRU eviction', () => {
    TestBed.configureTestingModule({ providers: [provideGyro({ maxIdleEntries: 2 })] });
    const detail = queuedQueryByArgs<string, Task>((id) => [taskByIdTag(id)]);
    const gyro = getGyro();

    gyro.setQueryData(detail.query, '1', { id: '1', title: 't1' });
    gyro.setQueryData(detail.query, '2', { id: '2', title: 't2' });
    gyro.setQueryData(detail.query, '3', { id: '3', title: 't3' });

    // '2' and '3' stay warm; '1' was evicted as least recently used.
    const host2 = mountWithArgs(detail.query, '2');
    const host3 = mountWithArgs(detail.query, '3');
    expect(host2.ref.data()).toEqual({ id: '2', title: 't2' });
    expect(host3.ref.data()).toEqual({ id: '3', title: 't3' });
    expect(detail.handler).not.toHaveBeenCalled();

    const host1 = mountWithArgs(detail.query, '1');
    expect(host1.ref.status()).toBe('pending');
    expect(host1.ref.isFetching()).toBe(true);
    expect(detail.handler).toHaveBeenCalledTimes(1);
  });

  it('evicts a seeded cold entry immediately when maxIdleEntries is 0', () => {
    TestBed.configureTestingModule({ providers: [provideGyro({ maxIdleEntries: 0 })] });
    const list = queuedQuery<Task[]>();
    const gyro = getGyro();

    gyro.setQueryData(list.query, [{ id: '1', title: 'ephemeral' }]);

    const { ref } = mountQuery(list.query);
    expect(ref.status()).toBe('pending');
    expect(ref.data()).toBeUndefined();
    expect(list.handler).toHaveBeenCalledTimes(1);
  });

  it('applies synchronously without re-running query.schema, clears stale and error, and sets status to success', async () => {
    const validate = vi.fn(() => ({ value: { id: '1', title: 'validated' } }));
    const spySchema: StandardSchemaV1<unknown, Task> = {
      '~standard': { version: 1, vendor: 'test', validate },
    };
    const calls: ReturnType<typeof deferred<unknown>>[] = [];
    const handler = vi.fn(() => {
      const call = deferred<unknown>();
      calls.push(call);
      return call.promise;
    });
    const query = defineQuery({ handler, tags: [tasksTag()], schema: spySchema });

    const { fixture, ref } = mountQuery(query);
    calls[0].reject(new Error('network error'));
    await vi.waitFor(() => expect(ref.status()).toBe('error'));
    expect(validate).not.toHaveBeenCalled();

    const gyro = getGyro();
    // Overwrite an errored entry: clears error, sets status to success, never calls schema.
    gyro.setQueryData(query, { id: '1', title: 'pushed-over-error' });
    expect(snapshot(ref)).toEqual({
      status: 'success',
      data: { id: '1', title: 'pushed-over-error' },
      error: undefined,
      isLoading: false,
      isFetching: false,
    });
    expect(validate).not.toHaveBeenCalled();

    // Unsubscribe, invalidate to mark stale, then overwrite via setQueryData -> clears stale.
    fixture.destroy();
    gyro.invalidate(tasksTag());
    gyro.setQueryData(query, { id: '1', title: 'fresh-over-stale' });
    expect(validate).not.toHaveBeenCalled();

    const remounted = mountQuery(query);
    expect(snapshot(remounted.ref)).toEqual({
      status: 'success',
      data: { id: '1', title: 'fresh-over-stale' },
      error: undefined,
      isLoading: false,
      isFetching: false,
    });
    expect(handler).toHaveBeenCalledTimes(1);
    expect(validate).not.toHaveBeenCalled();
  });

  it('shows a write made during a running fetch at once without aborting the fetch, and keeps showing it once the fetch lands', async () => {
    const list = queuedQuery<Task[]>([tasksTag()]);
    const { ref } = mountQuery(list.query);
    const gyro = getGyro();
    list.calls[0].resolve([{ id: '1', title: 'v1' }]);
    await vi.waitFor(() => expect(ref.isFetching()).toBe(false));

    gyro.invalidate(tasksTag());
    gyro.setQueryData(list.query, [{ id: '1', title: 'written' }]);

    expect(list.signals[1].aborted).toBe(false);
    expect(snapshot(ref)).toEqual({
      status: 'success',
      data: [{ id: '1', title: 'written' }],
      error: undefined,
      isLoading: false,
      isFetching: true,
    });

    list.calls[1].resolve([{ id: '1', title: 'fetched' }]);
    await vi.waitFor(() => expect(ref.isFetching()).toBe(false));

    expect(list.signals[1].aborted).toBe(false);
    expect(snapshot(ref)).toEqual({
      status: 'success',
      data: [{ id: '1', title: 'written' }],
      error: undefined,
      isLoading: false,
      isFetching: false,
    });
    expect(list.handler).toHaveBeenCalledTimes(2);
  });

  it("ends a query's first load at once when written before its fetch lands", async () => {
    const list = queuedQuery<Task[]>();
    const { ref } = mountQuery(list.query);
    expect(ref.isLoading()).toBe(true);

    getGyro().setQueryData(list.query, [{ id: '1', title: 'written' }]);

    expect(snapshot(ref)).toEqual({
      status: 'success',
      data: [{ id: '1', title: 'written' }],
      error: undefined,
      isLoading: false,
      isFetching: true,
    });

    list.calls[0].resolve([{ id: '1', title: 'fetched' }]);
    await vi.waitFor(() => expect(ref.isFetching()).toBe(false));
    expect(ref.data()).toEqual([{ id: '1', title: 'written' }]);
  });

  it('keeps a queued Trailing Refetch across a write, running it once and showing its result', async () => {
    const list = queuedQuery<Task[]>([tasksTag()]);
    const { ref } = mountQuery(list.query);
    const gyro = getGyro();

    gyro.invalidate(tasksTag());
    gyro.setQueryData(list.query, [{ id: '1', title: 'written' }]);
    expect(list.handler).toHaveBeenCalledTimes(1);

    list.calls[0].resolve([{ id: '1', title: 'fetched' }]);
    await vi.waitFor(() => expect(list.handler).toHaveBeenCalledTimes(2));
    expect(ref.data()).toEqual([{ id: '1', title: 'written' }]);
    expect(ref.isFetching()).toBe(true);

    list.calls[1].resolve([{ id: '1', title: 'trailing' }]);
    await vi.waitFor(() => expect(ref.isFetching()).toBe(false));
    expect(ref.data()).toEqual([{ id: '1', title: 'trailing' }]);
    expect(list.handler).toHaveBeenCalledTimes(2);
  });

  it('keeps the written value and reports the error when the running fetch fails, then lets the next fetch replace it', async () => {
    const list = queuedQuery<Task[]>([tasksTag()]);
    const { ref } = mountQuery(list.query);
    const gyro = getGyro();
    const failure = new Error('network error');

    gyro.setQueryData(list.query, [{ id: '1', title: 'written' }]);
    list.calls[0].reject(failure);
    await vi.waitFor(() => expect(ref.isFetching()).toBe(false));

    expect(snapshot(ref)).toEqual({
      status: 'error',
      data: [{ id: '1', title: 'written' }],
      error: failure,
      isLoading: false,
      isFetching: false,
    });

    gyro.invalidate(tasksTag());
    list.calls[1].resolve([{ id: '1', title: 'refetched' }]);
    await vi.waitFor(() => expect(ref.isFetching()).toBe(false));
    expect(ref.data()).toEqual([{ id: '1', title: 'refetched' }]);
    expect(ref.status()).toBe('success');
  });

  it('replaces the written value with the result of a fetch started after the write', async () => {
    const list = queuedQuery<Task[]>([tasksTag()]);
    const { ref } = mountQuery(list.query);
    const gyro = getGyro();
    list.calls[0].resolve([{ id: '1', title: 'v1' }]);
    await vi.waitFor(() => expect(ref.isFetching()).toBe(false));

    gyro.setQueryData(list.query, [{ id: '1', title: 'written' }]);
    gyro.invalidate(tasksTag());
    expect(ref.data()).toEqual([{ id: '1', title: 'written' }]);

    list.calls[1].resolve([{ id: '1', title: 'refetched' }]);
    await vi.waitFor(() => expect(ref.isFetching()).toBe(false));
    expect(ref.data()).toEqual([{ id: '1', title: 'refetched' }]);
  });

  it('restarts an active poll countdown from the write timestamp, or from the settlement of a fetch running at the write', async () => {
    vi.useFakeTimers();
    try {
      const calls: ReturnType<typeof deferred<Task[]>>[] = [];
      const handler = vi.fn(() => {
        const call = deferred<Task[]>();
        calls.push(call);
        return call.promise;
      });
      const polled = defineQuery({ handler, pollIntervalMs: 1000 });
      const { ref } = mountQuery(polled);
      const gyro = getGyro();

      calls[0].resolve([{ id: '1', title: 'v1' }]);
      await vi.advanceTimersByTimeAsync(0);

      // At t=600, a direct write resets the countdown to a full 1000ms (next poll at t=1600).
      await vi.advanceTimersByTimeAsync(600);
      gyro.setQueryData(polled, [{ id: '1', title: 'pushed-at-600' }]);
      expect(ref.data()).toEqual([{ id: '1', title: 'pushed-at-600' }]);

      // The original deadline, t=1000, passes with no poll.
      await vi.advanceTimersByTimeAsync(999);
      expect(handler).toHaveBeenCalledTimes(1);

      await vi.advanceTimersByTimeAsync(1);
      expect(handler).toHaveBeenCalledTimes(2);

      // A write at t=1800, while poll fetch #2 runs, leaves the fetch running.
      await vi.advanceTimersByTimeAsync(200);
      gyro.setQueryData(polled, [{ id: '1', title: 'pushed-at-1800' }]);
      expect(ref.isFetching()).toBe(true);

      // Fetch #2 lands at t=2100, so the next poll is due at t=3100.
      await vi.advanceTimersByTimeAsync(300);
      calls[1].resolve([{ id: '1', title: 'poll-2' }]);
      await vi.advanceTimersByTimeAsync(0);
      expect(ref.isFetching()).toBe(false);
      expect(ref.data()).toEqual([{ id: '1', title: 'pushed-at-1800' }]);

      await vi.advanceTimersByTimeAsync(999);
      expect(handler).toHaveBeenCalledTimes(2);

      await vi.advanceTimersByTimeAsync(1);
      expect(handler).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it('isolates setQueryData writes per root injector', () => {
    const list = queuedQuery<Task[]>();
    const firstGyro = getGyro();
    firstGyro.setQueryData(list.query, [{ id: '1', title: 'injector-1' }]);

    TestBed.resetTestingModule();
    const secondHost = mountQuery(list.query);

    expect(secondHost.ref.status()).toBe('pending');
    expect(secondHost.ref.data()).toBeUndefined();
    expect(list.handler).toHaveBeenCalledTimes(1);
  });
});

describe('injectGyro().getQueryData', () => {
  it('infers the data type and rejects wrong or missing args', () => {
    const list = defineQuery({ handler: async (): Promise<Task[]> => [] });
    const byId = defineQuery({ handler: async (id: string): Promise<Task> => ({ id, title: '' }) });
    const gyro = getGyro();

    expectTypeOf(gyro.getQueryData(list)).toEqualTypeOf<Task[] | undefined>();
    expectTypeOf(gyro.getQueryData(byId, '1')).toEqualTypeOf<Task | undefined>();

    // Compile-time rejection checks (not executed).
    void (() => {
      // @ts-expect-error parameterized query requires args
      gyro.getQueryData(byId);
      // @ts-expect-error parameterized query rejects wrong args type
      gyro.getQueryData(byId, 123);
      // @ts-expect-error zero-arg query rejects args
      gyro.getQueryData(list, 'unexpected-arg');
    });
  });

  it('returns the data of the exact entry, matching object args by value', async () => {
    const list = queuedQuery<Task[]>();
    const filtered = queuedQueryByArgs<{ status: string; owner?: string }, Task[]>();
    mountQuery(list.query);
    const open = mountWithArgs(filtered.query, { status: 'open' });
    mountWithArgs(filtered.query, { status: 'done' });
    list.calls[0].resolve([{ id: '1', title: 'listed' }]);
    filtered.calls[0].resolve([{ id: '2', title: 'open' }]);
    await vi.waitFor(() => expect(open.ref.status()).toBe('success'));
    const gyro = getGyro();

    expect(gyro.getQueryData(list.query)).toEqual([{ id: '1', title: 'listed' }]);
    expect(gyro.getQueryData(filtered.query, { owner: undefined, status: 'open' })).toEqual([
      { id: '2', title: 'open' },
    ]);
    // Cached, but still in its first load.
    expect(gyro.getQueryData(filtered.query, { status: 'done' })).toBeUndefined();
  });

  it('returns undefined for a query that is not cached, with no Setup Factory run, fetch, entry or change to the idle order', () => {
    TestBed.configureTestingModule({ providers: [provideGyro({ maxIdleEntries: 2 })] });
    const setupSpy = vi.fn();
    const unused = defineQuery(() => {
      setupSpy();
      return { handler: async (id: string): Promise<Task> => ({ id, title: '' }) };
    });
    const detail = queuedQueryByArgs<string, Task>();
    const gyro = getGyro();
    gyro.setQueryData(detail.query, '1', { id: '1', title: 'oldest' });
    gyro.setQueryData(detail.query, '2', { id: '2', title: 'newer' });

    expect(gyro.getQueryData(unused, '1')).toBeUndefined();
    expect(gyro.getQueryData(detail.query, 'missing')).toBeUndefined();
    expect(gyro.getQueryData(detail.query, '1')).toEqual({ id: '1', title: 'oldest' });
    expect(setupSpy).not.toHaveBeenCalled();
    expect(detail.handler).not.toHaveBeenCalled();

    // Reading '1' did not make it recently used, so it is still the first to go.
    gyro.setQueryData(detail.query, '3', { id: '3', title: 'newest' });
    expect(gyro.getQueryData(detail.query, '1')).toBeUndefined();
    expect(gyro.getQueryData(detail.query, '2')).toEqual({ id: '2', title: 'newer' });
  });
});

describe('injectGyro().update', () => {
  const tasksTag = defineTag('tasks');

  it("infers the data, args and return type of the update function from the query's definition", () => {
    const list = defineQuery({ handler: async (): Promise<Task[]> => [] });
    const byId = defineQuery({ handler: async (id: string): Promise<Task> => ({ id, title: '' }) });
    const validated = defineQuery({
      handler: async (_id: string): Promise<unknown> => ({}),
      schema: type({ at: 'string.date.iso.parse' }),
    });
    const gyro = getGyro();

    // Compile-time inference and rejection checks; nothing is cached, so no function runs.
    gyro.update(list, (data, args) => {
      expectTypeOf(data).toEqualTypeOf<Task[]>();
      expectTypeOf(args).toEqualTypeOf<void>();
      return data;
    });
    gyro.update(byId, (data, args) => {
      expectTypeOf(data).toEqualTypeOf<Task>();
      expectTypeOf(args).toEqualTypeOf<string>();
      return { ...data, title: args };
    });
    gyro.update(validated, (data) => {
      expectTypeOf(data).toEqualTypeOf<{ at: Date }>();
      return data;
    });
    // @ts-expect-error rejects a wrong return type
    gyro.update(list, () => 'not-a-task-list');
    // @ts-expect-error rejects a result missing a field
    gyro.update(byId, (data) => ({ id: data.id }));
    // @ts-expect-error rejects returning undefined
    gyro.update(byId, () => undefined);
    // @ts-expect-error rejects a direct value
    gyro.update(byId, { id: '1', title: 'value' });
  });

  it('accepts a literal set on a union field with no cast, by query and by Typed Tag, and rejects one outside it', () => {
    interface Item {
      id: string;
      status: 'open' | 'done';
    }
    const itemTag = defineTag<Item>('item');
    const byId = defineQuery({
      handler: async (id: string): Promise<Item> => ({ id, status: 'open' }),
      tags: [itemTag()],
    });
    const gyro = getGyro();
    gyro.setQueryData(byId, '1', { id: '1', status: 'open' });

    gyro.update(byId, (item) => ({ ...item, status: 'done' }));
    expect(gyro.getQueryData(byId, '1')?.status).toBe('done');
    gyro.update(itemTag(), (item) => ({ ...item, status: 'open' }));
    expect(gyro.getQueryData(byId, '1')?.status).toBe('open');

    void (() => {
      // @ts-expect-error rejects a value the field cannot hold
      gyro.update(byId, (item) => ({ ...item, status: 'gone' }));
      // @ts-expect-error by tag too
      gyro.update(itemTag(), (item) => ({ ...item, status: 'gone' }));
    });
  });

  it('changes every cached entry of the query at once, by its args and with no request, and no other query', async () => {
    interface Joined {
      task: Task;
      assignee: string;
    }
    const joined = queuedQueryByArgs<{ status: string }, Joined>();
    const other = queuedQuery<Joined>();
    const open = mountWithArgs(joined.query, { status: 'open' });
    const done = mountWithArgs(joined.query, { status: 'done' });
    const otherHost = mountQuery(other.query);
    const original = { task: { id: '1', title: 'v1' }, assignee: 'ana' };
    for (const call of [...joined.calls, ...other.calls]) call.resolve(original);
    await vi.waitFor(() => expect(otherHost.ref.status()).toBe('success'));
    await vi.waitFor(() => expect(done.ref.status()).toBe('success'));
    // An entry with no subscriber is updated too.
    done.fixture.destroy();
    const gyro = getGyro();

    gyro.update(joined.query, (data, { status }) => ({
      ...data,
      task: { ...data.task, title: `updated ${status}` },
    }));

    expect(open.ref.data()).toEqual({ task: { id: '1', title: 'updated open' }, assignee: 'ana' });
    expect(gyro.getQueryData(joined.query, { status: 'done' })).toEqual({
      task: { id: '1', title: 'updated done' },
      assignee: 'ana',
    });
    expect(otherHost.ref.data()).toBe(original);
    expect(joined.handler).toHaveBeenCalledTimes(2);
    expect(other.handler).toHaveBeenCalledTimes(1);
  });

  it('re-renders only the views whose data changed', async () => {
    const lists = queuedQueryByArgs<string, Task[]>();
    const renders: string[] = [];
    @Component({ selector: 'lib-render-host', template: '{{ render("open", open.data()) }}' })
    class OpenHost {
      readonly open = injectQuery(lists.query, () => 'open');
      render(name: string, data: Task[] | undefined) {
        renders.push(name);
        return data?.length;
      }
    }
    @Component({ selector: 'lib-render-done-host', template: '{{ render("done", done.data()) }}' })
    class DoneHost {
      readonly done = injectQuery(lists.query, () => 'done');
      render(name: string, data: Task[] | undefined) {
        renders.push(name);
        return data?.length;
      }
    }
    const fixtures = [TestBed.createComponent(OpenHost), TestBed.createComponent(DoneHost)];
    const render = () => fixtures.forEach((fixture) => fixture.detectChanges(false));
    render();
    lists.calls[0].resolve([{ id: '1', title: 'open task' }]);
    lists.calls[1].resolve([{ id: '2', title: 'done task' }]);
    const gyro = getGyro();
    await vi.waitFor(() => expect(gyro.getQueryData(lists.query, 'done')).toBeDefined());
    render();
    renders.length = 0;

    // `map` returns a new array for both lists, but the 'done' one holds the same items.
    gyro.update(lists.query, (data) =>
      data.map((task) => (task.id === '1' ? { ...task, title: 'renamed' } : task)),
    );
    render();
    expect(renders).toEqual(['open']);

    gyro.update(lists.query, (data) => data);
    render();
    expect(renders).toEqual(['open']);
  });

  it("shows an update made during a running fetch at once, and applies it again with the fetch's other changes", async () => {
    const list = queuedQuery<Task[]>([tasksTag()]);
    const { ref } = mountQuery(list.query);
    const gyro = getGyro();
    list.calls[0].resolve([{ id: '1', title: 'v1' }]);
    await vi.waitFor(() => expect(ref.isFetching()).toBe(false));

    gyro.invalidate(tasksTag());
    gyro.update(list.query, (data) =>
      data.map((task) => (task.id === '1' ? { ...task, title: 'updated' } : task)),
    );
    expect(ref.data()).toEqual([{ id: '1', title: 'updated' }]);
    expect(ref.isFetching()).toBe(true);
    expect(list.signals[1].aborted).toBe(false);

    list.calls[1].resolve([
      { id: '1', title: 'v1' },
      { id: '2', title: 'added on the server' },
    ]);
    await vi.waitFor(() => expect(ref.isFetching()).toBe(false));
    expect(ref.data()).toEqual([
      { id: '1', title: 'updated' },
      { id: '2', title: 'added on the server' },
    ]);
    expect(list.handler).toHaveBeenCalledTimes(2);
  });

  it("applies an update made during a query's first load when its data lands, with the entry's args and never undefined data", async () => {
    const detail = queuedQueryByArgs<string, Task>();
    const { ref } = mountWithArgs(detail.query, '1');
    const updateTask = vi.fn((task: Task, id: string) => ({ ...task, title: `updated ${id}` }));

    getGyro().update(detail.query, updateTask);
    expect(updateTask).not.toHaveBeenCalled();
    expect(ref.status()).toBe('pending');
    expect(ref.isLoading()).toBe(true);

    detail.calls[0].resolve({ id: '1', title: 'v1' });
    await vi.waitFor(() => expect(ref.isFetching()).toBe(false));
    expect(ref.data()).toEqual({ id: '1', title: 'updated 1' });
    expect(updateTask).toHaveBeenCalledExactlyOnceWith({ id: '1', title: 'v1' }, '1');
  });

  it('creates no entry, runs no Setup Factory, and leaves the idle order as it was', () => {
    TestBed.configureTestingModule({ providers: [provideGyro({ maxIdleEntries: 2 })] });
    const setupSpy = vi.fn();
    const unused = defineQuery(() => {
      setupSpy();
      return { handler: async (id: string): Promise<Task> => ({ id, title: '' }) };
    });
    const detail = queuedQueryByArgs<string, Task>();
    const gyro = getGyro();
    gyro.setQueryData(detail.query, '1', { id: '1', title: 'oldest' });
    gyro.setQueryData(detail.query, '2', { id: '2', title: 'newer' });
    const rename = vi.fn((task: Task) => ({ ...task, title: 'updated' }));

    gyro.update(unused, rename);
    expect(rename).not.toHaveBeenCalled();
    expect(setupSpy).not.toHaveBeenCalled();

    gyro.update(detail.query, (task, id) => (id === '1' ? rename(task) : task));
    expect(gyro.getQueryData(detail.query, '1')).toEqual({ id: '1', title: 'updated' });

    // Updating '1' did not make it recently used, so it is still the first to go.
    gyro.setQueryData(detail.query, '3', { id: '3', title: 'newest' });
    expect(gyro.getQueryData(detail.query, '1')).toBeUndefined();
    expect(gyro.getQueryData(detail.query, '2')).toEqual({ id: '2', title: 'newer' });
  });

  it('leaves status, error and staleness as they were', async () => {
    const failing = queuedQuery<Task[]>([tasksTag()]);
    const failHost = mountQuery(failing.query);
    const empty = queuedQuery<Task[]>();
    const emptyHost = mountQuery(empty.query);
    const gyro = getGyro();
    const failure = new Error('upstream 500');
    failing.calls[0].resolve([{ id: '1', title: 'v1' }]);
    empty.calls[0].reject(failure);
    await vi.waitFor(() => expect(failHost.ref.status()).toBe('success'));
    gyro.invalidate(tasksTag());
    failing.calls[1].reject(failure);
    await vi.waitFor(() => expect(failHost.ref.status()).toBe('error'));
    await vi.waitFor(() => expect(emptyHost.ref.status()).toBe('error'));
    const append = (data: Task[]) => [...data, { id: '2', title: 'updated' }];

    gyro.update(failing.query, append);
    gyro.update(empty.query, append);

    expect(snapshot(failHost.ref)).toEqual({
      status: 'error',
      data: [
        { id: '1', title: 'v1' },
        { id: '2', title: 'updated' },
      ],
      error: failure,
      isLoading: false,
      isFetching: false,
    });
    // It failed its first load, so it has no data to update.
    expect(snapshot(emptyHost.ref)).toEqual({
      status: 'error',
      data: undefined,
      error: failure,
      isLoading: false,
      isFetching: false,
    });

    // An entry marked stale is still refetched on its next mount, after an update.
    failHost.fixture.destroy();
    gyro.invalidate(tasksTag());
    gyro.update(failing.query, append);
    expect(failing.handler).toHaveBeenCalledTimes(2);
    mountQuery(failing.query);
    expect(failing.handler).toHaveBeenCalledTimes(3);
  });

  it('leaves the poll countdown as it was', async () => {
    vi.useFakeTimers();
    try {
      const handler = vi.fn(async (): Promise<Task[]> => []);
      const polled = defineQuery({ handler, pollIntervalMs: 1000 });
      const { ref } = mountQuery(polled);
      await vi.advanceTimersByTimeAsync(600);

      getGyro().update(polled, () => [{ id: '1', title: 'updated' }]);
      expect(ref.data()).toEqual([{ id: '1', title: 'updated' }]);

      await vi.advanceTimersByTimeAsync(399);
      expect(handler).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(handler).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('changes no entry and throws to the caller when the function throws for any of them', async () => {
    const detail = queuedQueryByArgs<string, Task>(() => [tasksTag()]);
    const first = mountWithArgs(detail.query, '1');
    const second = mountWithArgs(detail.query, '2');
    detail.calls[0].resolve({ id: '1', title: 'v1' });
    detail.calls[1].resolve({ id: '2', title: 'v1' });
    await vi.waitFor(() => expect(second.ref.status()).toBe('success'));
    const gyro = getGyro();
    gyro.invalidate(tasksTag());
    const bug = new Error('bug in the update');

    expect(() =>
      gyro.update(detail.query, (task, id) => {
        if (id === '2') throw bug;
        return { ...task, title: 'updated' };
      }),
    ).toThrow(bug);
    expect(first.ref.data()).toEqual({ id: '1', title: 'v1' });
    expect(second.ref.data()).toEqual({ id: '2', title: 'v1' });

    // Nor is it kept for the fetch that was running.
    detail.calls[2].resolve({ id: '1', title: 'v2' });
    detail.calls[3].resolve({ id: '2', title: 'v2' });
    await vi.waitFor(() => expect(second.ref.isFetching()).toBe(false));
    expect(first.ref.data()).toEqual({ id: '1', title: 'v2' });
    expect(second.ref.data()).toEqual({ id: '2', title: 'v2' });
  });

  it("shows the fetch's data and reports to ErrorHandler when the function throws only on a landing fetch", async () => {
    const handleError = vi.fn();
    TestBed.configureTestingModule({
      providers: [{ provide: ErrorHandler, useValue: { handleError } }],
    });
    const list = queuedQuery<Task[]>([tasksTag()]);
    const { ref } = mountQuery(list.query);
    const gyro = getGyro();
    const bug = new Error('bug in the update');

    gyro.update(list.query, () => {
      throw bug;
    });
    expect(handleError).not.toHaveBeenCalled();
    list.calls[0].resolve([{ id: '1', title: 'v1' }]);
    await vi.waitFor(() => expect(handleError).toHaveBeenCalledExactlyOnceWith(bug));

    expect(snapshot(ref)).toEqual({
      status: 'success',
      data: [{ id: '1', title: 'v1' }],
      error: undefined,
      isLoading: false,
      isFetching: false,
    });

    // The failed update is forgotten, so the next fetch does not run it.
    gyro.invalidate(tasksTag());
    list.calls[1].resolve([{ id: '1', title: 'v2' }]);
    await vi.waitFor(() => expect(ref.data()).toEqual([{ id: '1', title: 'v2' }]));
    expect(handleError).toHaveBeenCalledTimes(1);
  });

  it('tracks nothing for an effect that reads or updates cached data', () => {
    const list = queuedQuery<Task[]>();
    const gyro = getGyro();
    gyro.setQueryData(list.query, []);
    const runs = vi.fn();
    TestBed.runInInjectionContext(() =>
      effect(() => {
        runs(gyro.getQueryData(list.query)?.length);
        gyro.update(list.query, (data) => [...data, { id: '1', title: 'updated' }]);
      }),
    );
    TestBed.tick();
    expect(runs).toHaveBeenCalledExactlyOnceWith(0);

    gyro.setQueryData(list.query, []);
    TestBed.tick();
    expect(runs).toHaveBeenCalledTimes(1);
  });
});

describe('injectGyro().update by Typed Tag', () => {
  interface Joined {
    task: Task;
    assignee: string;
  }
  const allTag = defineTag<Task[]>('tasks');
  const byIdTag = defineTag<Task, [id: string]>((id) => `task:${id}`);
  const plainTag = defineTag('tasks');
  const rename = (task: Task): Task => ({ ...task, title: 'updated' });

  it('infers the data and return type of the update function from the tag', () => {
    const gyro = getGyro();

    // Compile-time inference and rejection checks; nothing is cached, so no function runs.
    gyro.update(allTag(), (data) => {
      expectTypeOf(data).toEqualTypeOf<Task[]>();
      return data;
    });
    gyro.update(byIdTag('1'), (data) => {
      expectTypeOf(data).toEqualTypeOf<Task>();
      return { ...data, title: 'updated' };
    });
    // @ts-expect-error rejects a wrong return type
    gyro.update(byIdTag('1'), () => 'not-a-task');
    // @ts-expect-error a tag spans queries of different args, so the function gets none
    gyro.update(byIdTag('1'), (data, args: string) => ({ ...data, title: args }));
    // @ts-expect-error rejects a plain tag
    gyro.update(plainTag(), (data) => data);
    // @ts-expect-error rejects an invalidation-only tag
    gyro.update(invalidationOnly(byIdTag('1')), (data) => data);
  });

  it('changes every cached entry carrying the tag, across query definitions, at once and with no request', async () => {
    const detail = queuedQueryByArgs<string, Task>((id) => [byIdTag(id)]);
    const preview = queuedQuery<Task>([plainTag(), byIdTag('1')]);
    const first = mountWithArgs(detail.query, '1');
    const second = mountWithArgs(detail.query, '2');
    const previewHost = mountQuery(preview.query);
    detail.calls[0].resolve({ id: '1', title: 'v1' });
    detail.calls[1].resolve({ id: '2', title: 'v1' });
    preview.calls[0].resolve({ id: '1', title: 'v1' });
    await vi.waitFor(() => expect(previewHost.ref.status()).toBe('success'));
    await vi.waitFor(() => expect(second.ref.status()).toBe('success'));
    // An entry with no subscriber is updated too.
    previewHost.fixture.destroy();
    const gyro = getGyro();

    gyro.update(byIdTag('1'), rename);

    expect(first.ref.data()).toEqual({ id: '1', title: 'updated' });
    expect(gyro.getQueryData(preview.query)).toEqual({ id: '1', title: 'updated' });
    expect(second.ref.data()).toEqual({ id: '2', title: 'v1' });
    expect(detail.handler).toHaveBeenCalledTimes(2);
    expect(preview.handler).toHaveBeenCalledTimes(1);
  });

  it('passes the update function the data alone, so its other defaults hold', () => {
    const detail = queuedQueryByArgs<string, Task>((id) => [byIdTag(id)]);
    const gyro = getGyro();
    gyro.setQueryData(detail.query, '1', { id: '1', title: 'v1' });

    gyro.update(byIdTag('1'), (task, title = 'by default') => ({ ...task, title }));

    expect(gyro.getQueryData(detail.query, '1')).toEqual({ id: '1', title: 'by default' });
  });

  it('does nothing for a tag no cached entry carries, or whose entry was evicted', () => {
    TestBed.configureTestingModule({ providers: [provideGyro({ maxIdleEntries: 1 })] });
    const detail = queuedQueryByArgs<string, Task>((id) => [byIdTag(id)]);
    const gyro = getGyro();
    gyro.setQueryData(detail.query, '1', { id: '1', title: 'v1' });
    gyro.setQueryData(detail.query, '2', { id: '2', title: 'v1' });
    const update = vi.fn(rename);

    gyro.update(byIdTag('1'), update);
    gyro.update(byIdTag('unknown'), update);

    expect(update).not.toHaveBeenCalled();
    expect(gyro.getQueryData(detail.query, '1')).toBeUndefined();
  });

  it('refetches a join carrying the tag as invalidation only when the tag is invalidated, and never updates it', async () => {
    const detail = queuedQuery<Task>([byIdTag('1')]);
    const joined = queuedQuery<Joined>([invalidationOnly(byIdTag('1'))]);
    const detailHost = mountQuery(detail.query);
    const joinedHost = mountQuery(joined.query);
    const original = { task: { id: '1', title: 'v1' }, assignee: 'ana' };
    detail.calls[0].resolve(original.task);
    joined.calls[0].resolve(original);
    await vi.waitFor(() => expect(joinedHost.ref.status()).toBe('success'));
    const gyro = getGyro();

    gyro.update(byIdTag('1'), rename);
    expect(detailHost.ref.data()).toEqual({ id: '1', title: 'updated' });
    expect(joinedHost.ref.data()).toBe(original);
    expect(joined.handler).toHaveBeenCalledTimes(1);

    gyro.invalidate(byIdTag('1'));
    expect(detail.handler).toHaveBeenCalledTimes(2);
    expect(joined.handler).toHaveBeenCalledTimes(2);

    // Nor is an update made during its refetch applied to the join that lands.
    gyro.update(byIdTag('1'), rename);
    const refetched = { task: { id: '1', title: 'v2' }, assignee: 'ana' };
    joined.calls[1].resolve(refetched);
    await vi.waitFor(() => expect(joinedHost.ref.isFetching()).toBe(false));
    expect(joinedHost.ref.data()).toBe(refetched);
  });

  it('invalidates the same entries by an invalidation-only tag as by the tag itself', async () => {
    const detail = queuedQuery<Task>([byIdTag('1')]);
    const joined = queuedQuery<Joined>([invalidationOnly(byIdTag('1'))]);
    const other = queuedQuery<Joined>([invalidationOnly(byIdTag('2'))]);
    const task = { id: '1', title: 'v1' };
    const refs = [mountQuery(detail.query), mountQuery(joined.query), mountQuery(other.query)].map(
      ({ ref }) => ref,
    );
    detail.calls[0].resolve(task);
    joined.calls[0].resolve({ task, assignee: 'ana' });
    other.calls[0].resolve({ task: { id: '2', title: 'v1' }, assignee: 'ana' });
    await vi.waitFor(() => expect(refs.map((ref) => ref.isFetching())).not.toContain(true));

    getGyro().invalidate(invalidationOnly(byIdTag('1')));

    expect(refs.map((ref) => ref.isFetching())).toEqual([true, true, false]);
  });
});
