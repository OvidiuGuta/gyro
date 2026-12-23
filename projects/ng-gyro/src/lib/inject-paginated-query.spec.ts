import { effect, ErrorHandler, PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { type } from 'arktype';
import { provideGyro } from './config';
import { SKIP } from './inject-entry';
import { definePaginatedQuery, type PaginatedQueryRef } from './paginated-query';
import { SchemaValidationError } from './schema-validation';
import {
  controlledSubscribable,
  getGyro,
  mountPaginated,
  queuedPaginatedQuery,
  settled,
} from './spec-helpers';

const snapshot = <TItem, TResult>(ref: PaginatedQueryRef<TItem, TResult>) => ({
  data: ref.data(),
  error: ref.error(),
  status: ref.status(),
  isLoading: ref.isLoading(),
  isFetching: ref.isFetching(),
  isLoadingMore: ref.isLoadingMore(),
  hasMore: ref.hasMore(),
});
/** What `snapshot` gives for a list at rest that has more to load. */
const showing = (...data: string[]) => ({
  data,
  error: undefined,
  status: 'success',
  isLoading: false,
  isFetching: false,
  isLoadingMore: false,
  hasMore: true,
});

/** Mounts a queued paginated query whose first page has loaded `['a', 'b']`. */
async function mountFirstPage(options?: Parameters<typeof queuedPaginatedQuery>[0]) {
  const queued = queuedPaginatedQuery(options);
  const mounted = mountPaginated(queued.query, undefined);
  queued.calls[0].resolve({ items: ['a', 'b'], total: 5 });
  await settled();
  return { ...queued, ...mounted };
}

describe('injectPaginatedQuery', () => {
  it('loads the first page, then adds each next page to one flat list until a short page ends it', async () => {
    const { query, calls, pages } = queuedPaginatedQuery();
    const { ref } = mountPaginated(query, undefined);
    expect(snapshot(ref)).toEqual({
      ...showing(),
      data: undefined,
      status: 'pending',
      isLoading: true,
      isFetching: true,
      hasMore: false,
    });
    expect(ref.lastResult()).toBeUndefined();

    calls[0].resolve({ items: ['a', 'b'], total: 3 });
    await settled();
    expect(snapshot(ref)).toEqual(showing('a', 'b'));
    expect(ref.lastResult()).toEqual({ items: ['a', 'b'], total: 3 });

    ref.loadMore();
    // The loaded items stay in place, and only the bottom of the list is loading.
    expect(snapshot(ref)).toEqual({
      ...showing('a', 'b'),
      isFetching: true,
      isLoadingMore: true,
    });

    calls[1].resolve({ items: ['c'], total: 4 });
    await settled();
    expect(snapshot(ref)).toEqual({ ...showing('a', 'b', 'c'), hasMore: false });
    expect(ref.lastResult()).toEqual({ items: ['c'], total: 4 });
    expect(pages).toEqual([
      { skip: 0, take: 2 },
      { skip: 2, take: 2 },
    ]);
  });

  it('sends one request for repeated loadMore() calls, and none before the first page or after the end', async () => {
    const { query, calls } = queuedPaginatedQuery();
    const { ref } = mountPaginated(query, undefined);

    ref.loadMore();
    expect(ref.isLoadingMore()).toBe(false);
    calls[0].resolve({ items: ['a', 'b'] });
    await settled();
    expect(calls).toHaveLength(1);

    ref.loadMore();
    ref.loadMore();
    expect(calls).toHaveLength(2);
    calls[1].resolve({ items: ['c'] });
    await settled();

    ref.loadMore();
    expect(calls).toHaveLength(2);
    expect(ref.isLoadingMore()).toBe(false);
  });

  it('sends no request for loadMore() after a failed first load', async () => {
    const { query, calls } = queuedPaginatedQuery();
    const { ref } = mountPaginated(query, undefined);
    const failure = new Error('Server error');
    calls[0].reject(failure);
    await settled();

    ref.loadMore();

    expect(calls).toHaveLength(1);
    expect(snapshot(ref)).toEqual({
      ...showing(),
      data: undefined,
      error: failure,
      status: 'error',
      hasMore: false,
    });
  });

  it('ends a list whose length is an exact multiple of the page size after one empty page', async () => {
    const { ref, calls } = await mountFirstPage();
    ref.loadMore();

    calls[1].resolve({ items: [] });
    await settled();

    expect(snapshot(ref)).toEqual({ ...showing('a', 'b'), hasMore: false });
    ref.loadMore();
    expect(calls).toHaveLength(2);
  });

  it.each([undefined, null])('ends the list when nextPage returns %s', async (end) => {
    const handler = vi.fn(async (_args: unknown, { page }: { page: number }) => [`page ${page}`]);
    const query = definePaginatedQuery({
      firstPage: 1,
      handler,
      items: (result) => result,
      nextPage: (_result, page) => (page < 2 ? page + 1 : end),
    });
    const { ref } = mountPaginated(query, undefined);
    await settled();
    expect(ref.hasMore()).toBe(true);
    ref.loadMore();
    await settled();

    expect(ref.hasMore()).toBe(false);
    ref.loadMore();
    expect(handler).toHaveBeenCalledTimes(2);
    expect(ref.data()).toEqual(['page 1', 'page 2']);
  });

  it('shows an item that a newer one pushed down into the next page once, when itemId says what it is', async () => {
    const { ref, calls } = await mountFirstPage({ itemId: (letter) => letter });
    ref.loadMore();

    calls[1].resolve({ items: ['b', 'c'] });
    await settled();

    expect(snapshot(ref)).toEqual(showing('a', 'b', 'c'));
  });

  it('takes a Setup Factory, and a handler returning a Subscribable', async () => {
    const response = controlledSubscribable<string[]>();
    const query = definePaginatedQuery(() => ({
      firstPage: 1,
      handler: () => response.subscribable,
      items: (result) => result,
      nextPage: (_result, page) => page + 1,
    }));
    const { ref } = mountPaginated(query, undefined);

    response.next(['a']);
    await settled();

    expect(snapshot(ref)).toEqual(showing('a'));
  });

  it('shares one list and its requests between two components', async () => {
    const { query, ref, calls } = await mountFirstPage();
    const { ref: other } = mountPaginated(query, undefined);
    expect(snapshot(other)).toEqual(showing('a', 'b'));

    ref.loadMore();
    other.loadMore();
    expect(other.isLoadingMore()).toBe(true);
    expect(calls).toHaveLength(2);
    calls[1].resolve({ items: ['c', 'd'] });
    await settled();

    expect(snapshot(ref)).toEqual(showing('a', 'b', 'c', 'd'));
    expect(other.data()).toBe(ref.data());
  });

  it('shows every page loaded before on coming back, with no request, and carries on from there', async () => {
    const { query, fixture, ref, calls, pages } = await mountFirstPage();
    ref.loadMore();
    calls[1].resolve({ items: ['c', 'd'] });
    await settled();
    fixture.destroy();
    ref.loadMore();

    const { ref: back } = mountPaginated(query, undefined);

    expect(snapshot(back)).toEqual(showing('a', 'b', 'c', 'd'));
    expect(calls).toHaveLength(2);
    back.loadMore();
    expect(pages[2]).toEqual({ skip: 4, take: 2 });
  });

  it('keeps a list per args value, and loads nothing on SKIP', async () => {
    const { query, calls } = queuedPaginatedQuery<string>();
    const { ref, args, setArgs } = mountPaginated(query, SKIP);
    ref.loadMore();
    expect(snapshot(ref)).toEqual({
      ...showing(),
      data: undefined,
      status: 'idle',
      hasMore: false,
    });
    expect(calls).toHaveLength(0);

    setArgs('open');
    calls[0].resolve({ items: ['a', 'b'] });
    await settled();
    setArgs('done');
    expect(ref.data()).toBeUndefined();
    expect(ref.hasMore()).toBe(false);
    calls[1].resolve({ items: ['z'] });
    await settled();
    expect(snapshot(ref)).toEqual({ ...showing('z'), hasMore: false });

    // At once, before the ref has rendered with the new args.
    args.set('open');
    ref.loadMore();
    expect(snapshot(ref)).toEqual({
      ...showing('a', 'b'),
      isFetching: true,
      isLoadingMore: true,
    });
  });

  it('keeps the previous list and its last result, with no more to load, until the new args load', async () => {
    const { query, calls } = queuedPaginatedQuery<string>();
    const { ref, setArgs } = mountPaginated(query, 'open', { keepPreviousData: true });
    calls[0].resolve({ items: ['a', 'b'], total: 9 });
    await settled();

    setArgs('done');
    expect(snapshot(ref)).toEqual({
      ...showing('a', 'b'),
      status: 'pending',
      isFetching: true,
      hasMore: false,
    });
    expect(ref.lastResult()?.total).toBe(9);
    ref.loadMore();
    expect(calls).toHaveLength(2);

    calls[1].reject(new Error('Server error'));
    await settled();
    expect(ref.data()).toBeUndefined();
    expect(ref.lastResult()).toBeUndefined();
  });

  it('starts over from the first page once the idle limit dropped the list', async () => {
    TestBed.configureTestingModule({ providers: [provideGyro({ maxIdleEntries: 0 })] });
    const { query, fixture, pages } = await mountFirstPage();
    fixture.destroy();

    const { ref } = mountPaginated(query, undefined);

    expect(ref.data()).toBeUndefined();
    expect(pages).toEqual([
      { skip: 0, take: 2 },
      { skip: 0, take: 2 },
    ]);
  });

  it('drops the list and a next page on its way on reset(), and loads nothing until re-attached', async () => {
    const { ref, calls, pages, signals } = await mountFirstPage();
    ref.loadMore();

    getGyro().reset();
    expect(signals[1].aborted).toBe(true);
    calls[1].resolve({ items: ['c', 'd'] });
    await settled();
    ref.loadMore();

    expect(calls).toHaveLength(2);
    expect(snapshot(ref)).toEqual({
      ...showing(),
      data: undefined,
      status: 'idle',
      hasMore: false,
    });
    ref.invalidate();
    expect(pages[2]).toEqual({ skip: 0, take: 2 });
  });

  it('fetches nothing on the server platform', () => {
    TestBed.configureTestingModule({ providers: [{ provide: PLATFORM_ID, useValue: 'server' }] });
    const { query, calls } = queuedPaginatedQuery();
    const { ref } = mountPaginated(query, undefined);

    ref.loadMore();

    expect(calls).toHaveLength(0);
    expect(ref.status()).toBe('pending');
    expect(ref.isLoadingMore()).toBe(false);
  });

  it('turns a Page Result that fails the schema into an error and keeps it out of the list', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: ErrorHandler, useValue: { handleError: vi.fn() } }],
    });
    const results: unknown[] = [{ items: 'broken' }, { items: ['a'] }, { items: [1] }];
    const query = definePaginatedQuery({
      firstPage: 1,
      handler: async () => results.shift(),
      schema: type({ items: 'string[]' }),
      items: (result) => result.items,
      nextPage: (_result, page) => page + 1,
    });
    const { ref } = mountPaginated(query, undefined);
    await settled();
    expect(ref.error()).toBeInstanceOf(SchemaValidationError);
    expect(ref.data()).toBeUndefined();
    expect(ref.lastResult()).toBeUndefined();

    ref.invalidate();
    await settled();
    ref.loadMore();
    await settled();
    expect(snapshot(ref)).toEqual(showing('a'));
    expect(ref.lastResult()).toEqual({ items: ['a'] });
  });

  it('leaves the list as it was when a next page fails, reports the failure, and asks for that page again', async () => {
    const handleError = vi.fn();
    TestBed.configureTestingModule({
      providers: [{ provide: ErrorHandler, useValue: { handleError } }],
    });
    const { ref, calls, pages } = await mountFirstPage();
    const failure = new Error('Server error');
    ref.loadMore();

    calls[1].reject(failure);
    await settled();

    expect(snapshot(ref)).toEqual(showing('a', 'b'));
    expect(handleError).toHaveBeenCalledExactlyOnceWith(failure);
    ref.loadMore();
    expect(pages[2]).toEqual(pages[1]);
  });

  it('leaves the error of a failed refresh in place when a next page loads', async () => {
    const { ref, calls } = await mountFirstPage();
    const failure = new Error('Server error');
    ref.invalidate();
    calls[1].reject(failure);
    await settled();

    ref.loadMore();
    calls[2].resolve({ items: ['c', 'd'] });
    await settled();

    expect(snapshot(ref)).toEqual({
      ...showing('a', 'b', 'c', 'd'),
      error: failure,
      status: 'error',
    });
  });

  it('leaves the poll countdown alone', async () => {
    vi.useFakeTimers();
    try {
      const { query, calls, pages } = queuedPaginatedQuery({ pollIntervalMs: 1000 });
      const { ref } = mountPaginated(query, undefined);
      calls[0].resolve({ items: ['a', 'b'] });
      await vi.advanceTimersByTimeAsync(600);
      ref.loadMore();
      calls[1].resolve({ items: ['c', 'd'] });

      await vi.advanceTimersByTimeAsync(399);
      expect(calls).toHaveLength(2);
      await vi.advanceTimersByTimeAsync(1);

      expect(pages[2]).toEqual({ skip: 0, take: 2 });
      expect(ref.isLoadingMore()).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not make an effect that calls loadMore() follow the list', async () => {
    const { ref, calls } = await mountFirstPage();
    const runs = vi.fn(() => ref.loadMore());
    TestBed.runInInjectionContext(() => effect(runs));
    TestBed.tick();

    calls[1].resolve({ items: ['c', 'd'] });
    await settled();
    TestBed.tick();

    expect(runs).toHaveBeenCalledTimes(1);
  });
});
