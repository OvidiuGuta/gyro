import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { type } from 'arktype';
import type { QueryDataUpdater } from '../public-api';
import { provideGyro } from './config';
import { type GyroHandle, injectGyro } from './inject-gyro';
import { SKIP } from './inject-query';
import { defineQuery, type QueryRef } from './query';
import { deferred, mountQuery, mountWithArgs, queuedQuery, queuedQueryByArgs } from './spec-helpers';
import type { StandardSchemaV1 } from './standard-schema';
import { defineTag } from './tag';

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
    expectTypeOf<QueryDataUpdater<Task[]>>().toEqualTypeOf<
      Task[] | ((prev: Task[] | undefined) => Task[] | undefined)
    >();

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
      gyro.setQueryData(list, (prev) => {
        expectTypeOf(prev).toEqualTypeOf<Task[] | undefined>();
        return prev ? [...prev, { id: '2', title: 'Appended' }] : undefined;
      });
      gyro.setQueryData(byId, '1', { id: '1', title: 'Direct' });
      gyro.setQueryData(byId, '1', (prev) => {
        expectTypeOf(prev).toEqualTypeOf<Task | undefined>();
        return prev ? { ...prev, title: 'Updated' } : undefined;
      });
      gyro.setQueryData(validatedById, '1', {
        id: '1',
        title: 'Parsed',
        updatedAt: new Date('2026-12-01T00:00:00.000Z'),
      });
      gyro.setQueryData(validatedById, '1', (prev) => {
        expectTypeOf(prev).toEqualTypeOf<typeof TaskSchema.infer | undefined>();
        return prev;
      });

      // @ts-expect-error zero-arg query rejects wrong value type
      gyro.setQueryData(list, 'not-a-task-list');
      // @ts-expect-error zero-arg query rejects wrong updater return type
      gyro.setQueryData(list, () => 'not-a-task-list');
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

  it('updates mounted zero-arg subscribers synchronously with a direct value or updater and zero network refetches', async () => {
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

    gyro.setQueryData(list.query, (prev) =>
      prev ? [...prev, { id: '2', title: 'updater-v3' }] : undefined,
    );

    expect(ref.data()).toEqual([
      { id: '1', title: 'direct-v2' },
      { id: '2', title: 'updater-v3' },
    ]);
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

    gyro.setQueryData(filtered.query, { owner: 'ana', status: 'open' }, (prev) =>
      prev?.map((task) => ({ ...task, title: `${task.title}-patched` })),
    );

    expect(first.ref.data()).toEqual([{ id: '1', title: 'ana-v2-patched' }]);
    expect(other.ref.data()).toEqual([{ id: '2', title: 'bob-v1' }]);
    expect(filtered.handler).toHaveBeenCalledTimes(2);
  });

  it('seeds a cold entry with a direct value or non-undefined updater so a subsequent subscriber reads it immediately with zero fetch', () => {
    const list = queuedQuery<Task[]>([tasksTag()]);
    const detail = queuedQueryByArgs<string, Task>((id) => [taskByIdTag(id)]);
    const gyro = getGyro();

    gyro.setQueryData(list.query, [{ id: '1', title: 'seeded-list' }]);
    const observedPrev: (Task | undefined)[] = [];
    gyro.setQueryData(detail.query, '42', (prev) => {
      observedPrev.push(prev);
      return { id: '42', title: 'seeded-from-updater' };
    });

    expect(observedPrev).toEqual([undefined]);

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
      data: { id: '42', title: 'seeded-from-updater' },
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

  it('treats an updater returning undefined on a cold entry as a complete no-op without creating an entry or evicting LRU entries', () => {
    TestBed.configureTestingModule({ providers: [provideGyro({ maxIdleEntries: 1 })] });
    const setupSpy = vi.fn();
    const coldQuery = defineQuery(() => {
      setupSpy();
      return { handler: async (id: string): Promise<Task> => ({ id, title: `fetched-${id}` }) };
    });
    const warm = queuedQueryByArgs<string, Task>();
    const gyro = getGyro();

    // Fill the single idle slot with warm('keep').
    gyro.setQueryData(warm.query, 'keep', { id: 'keep', title: 'stay' });

    // Returning undefined for cold entries must not run setup, create an entry, or evict 'keep'.
    gyro.setQueryData(coldQuery, '1', () => undefined);
    gyro.setQueryData(warm.query, 'missing', () => undefined);

    expect(setupSpy).not.toHaveBeenCalled();

    const kept = mountWithArgs(warm.query, 'keep');
    expect(kept.ref.data()).toEqual({ id: 'keep', title: 'stay' });
    expect(warm.handler).not.toHaveBeenCalled();

    const missed = mountWithArgs(warm.query, 'missing');
    expect(missed.ref.status()).toBe('pending');
    expect(missed.ref.isFetching()).toBe(true);
    expect(warm.handler).toHaveBeenCalledTimes(1);
  });

  it('treats an updater returning undefined on existing success, error, stale, and in-flight entries as a complete no-op', async () => {
    const ok = queuedQuery<Task[]>([tasksTag()]);
    const failing = queuedQuery<Task[]>();
    const staleEntry = queuedQuery<Task[]>([tasksTag()]);
    const inFlight = queuedQuery<Task[]>();

    const okHost = mountQuery(ok.query);
    const failHost = mountQuery(failing.query);
    const staleHost = mountQuery(staleEntry.query);
    const inFlightHost = mountQuery(inFlight.query);

    const failure = new Error('upstream 500');
    ok.calls[0].resolve([{ id: '1', title: 'original' }]);
    failing.calls[0].reject(failure);
    staleEntry.calls[0].resolve([{ id: '1', title: 'stale-v1' }]);
    await vi.waitFor(() => expect(okHost.ref.status()).toBe('success'));
    await vi.waitFor(() => expect(failHost.ref.status()).toBe('error'));
    await vi.waitFor(() => expect(staleHost.ref.status()).toBe('success'));

    // Unsubscribe staleEntry and mark it stale.
    staleHost.fixture.destroy();
    const gyro = getGyro();
    gyro.invalidate(tasksTag());
    // Refetch ok's invalidation so ok is back in steady success.
    ok.calls[1].resolve([{ id: '1', title: 'original-v2' }]);
    await vi.waitFor(() => expect(okHost.ref.isFetching()).toBe(false));

    gyro.setQueryData(ok.query, () => undefined);
    gyro.setQueryData(failing.query, () => undefined);
    gyro.setQueryData(staleEntry.query, () => undefined);
    gyro.setQueryData(inFlight.query, () => undefined);

    expect(snapshot(okHost.ref)).toEqual({
      status: 'success',
      data: [{ id: '1', title: 'original-v2' }],
      error: undefined,
      isLoading: false,
      isFetching: false,
    });
    expect(snapshot(failHost.ref)).toEqual({
      status: 'error',
      data: undefined,
      error: failure,
      isLoading: false,
      isFetching: false,
    });
    // In-flight entry was not aborted or mutated.
    expect(inFlight.signals[0].aborted).toBe(false);
    expect(inFlightHost.ref.isFetching()).toBe(true);
    expect(inFlightHost.ref.status()).toBe('pending');
    inFlight.calls[0].resolve([{ id: '1', title: 'settled' }]);
    await vi.waitFor(() => expect(inFlightHost.ref.data()).toEqual([{ id: '1', title: 'settled' }]));

    // Stale idle entry remained stale and still refetches on remount.
    const remountedStale = mountQuery(staleEntry.query);
    expect(remountedStale.ref.isFetching()).toBe(true);
    expect(staleEntry.handler).toHaveBeenCalledTimes(2);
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

  it("runs an updater again on the landing fetch's result, keeping the fetch's other changes", async () => {
    const list = queuedQuery<Task[]>([tasksTag()]);
    const { ref } = mountQuery(list.query);
    const gyro = getGyro();
    list.calls[0].resolve([{ id: '1', title: 'v1' }]);
    await vi.waitFor(() => expect(ref.isFetching()).toBe(false));

    gyro.invalidate(tasksTag());
    gyro.setQueryData(list.query, (prev) =>
      prev?.map((task) => (task.id === '1' ? { ...task, title: 'pushed' } : task)),
    );
    expect(ref.data()).toEqual([{ id: '1', title: 'pushed' }]);

    list.calls[1].resolve([
      { id: '1', title: 'v1' },
      { id: '2', title: 'added on the server' },
    ]);
    await vi.waitFor(() => expect(ref.isFetching()).toBe(false));
    expect(ref.data()).toEqual([
      { id: '1', title: 'pushed' },
      { id: '2', title: 'added on the server' },
    ]);
  });

  it("keeps the landing fetch's data when an updater returns undefined for it", async () => {
    const detail = queuedQuery<Task>();
    const { ref } = mountQuery(detail.query);

    getGyro().setQueryData(detail.query, (prev) =>
      prev ? undefined : { id: '1', title: 'placeholder' },
    );
    expect(ref.data()).toEqual({ id: '1', title: 'placeholder' });

    detail.calls[0].resolve({ id: '1', title: 'fetched' });
    await vi.waitFor(() => expect(ref.isFetching()).toBe(false));
    expect(ref.data()).toEqual({ id: '1', title: 'fetched' });
  });

  it('restarts an active poll countdown from the write timestamp, or from the settlement of a fetch running at the write, and ignores undefined updater no-ops', async () => {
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

      // At t=1000 (original deadline), an undefined updater no-op does not reset the timer.
      await vi.advanceTimersByTimeAsync(400);
      expect(handler).toHaveBeenCalledTimes(1);
      gyro.setQueryData(polled, () => undefined);

      await vi.advanceTimersByTimeAsync(599);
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
