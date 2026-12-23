import { DOCUMENT, effect, ErrorHandler, PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { type } from 'arktype';
import { defineChannel } from './channel';
import { provideGyro } from './config';
import { SKIP } from './inject-entry';
import { defineMutation, type OptimisticContext } from './mutation';
import { definePaginatedQuery, type PaginatedQueryRef } from './paginated-query';
import type { QueryOptions } from './query';
import { SchemaValidationError } from './schema-validation';
import {
  controlledSubscribable,
  deferred,
  getGyro,
  mountMutation,
  mountPaginated,
  mountQuery,
  queuedPaginatedQuery,
  queuedQuery,
  settled,
} from './spec-helpers';
import { defineTag, invalidationOnly } from './tag';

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

describe('injectPaginatedQuery failing', () => {
  const failure = new Error('Server error');

  it('shows a failed next page in loadMoreError alone, clears it on loadMore(), and carries on from that page', async () => {
    const handleError = vi.fn();
    TestBed.configureTestingModule({
      providers: [{ provide: ErrorHandler, useValue: { handleError } }],
    });
    const { ref, calls, pages } = await mountFirstPage();
    const before = ref.lastResult();
    ref.loadMore();

    calls[1].reject(failure);
    await settled();

    expect(ref.loadMoreError()).toBe(failure);
    expect(snapshot(ref)).toEqual(showing('a', 'b'));
    expect(ref.lastResult()).toBe(before);
    expect(handleError).not.toHaveBeenCalled();

    ref.loadMore();
    expect(ref.loadMoreError()).toBeUndefined();
    expect(pages[2]).toEqual(pages[1]);
    calls[2].resolve({ items: ['c', 'd'] });
    await settled();
    expect(snapshot(ref)).toEqual(showing('a', 'b', 'c', 'd'));
    expect(ref.loadMoreError()).toBeUndefined();
  });

  it('keeps loadMoreError through a failed refresh, and clears it on a successful one', async () => {
    const { ref, calls } = await mountFirstPage();
    ref.loadMore();
    calls[1].reject(failure);
    await settled();

    ref.invalidate();
    calls[2].reject(new Error('Refresh failed'));
    await settled();
    expect(ref.loadMoreError()).toBe(failure);

    ref.invalidate();
    calls[3].resolve({ items: ['a', 'b'] });
    await settled();
    expect(ref.loadMoreError()).toBeUndefined();
    expect(snapshot(ref)).toEqual(showing('a', 'b'));
  });

  it('shows a failed first load and a failed refresh in error and status, not in loadMoreError', async () => {
    const { query, calls } = queuedPaginatedQuery();
    const { ref } = mountPaginated(query, undefined);
    calls[0].reject(failure);
    await settled();
    expect([ref.status(), ref.error(), ref.loadMoreError()]).toEqual(['error', failure, undefined]);

    ref.invalidate();
    calls[1].resolve({ items: ['a', 'b'] });
    await settled();
    ref.invalidate();
    calls[2].reject(failure);
    await settled();
    expect([ref.status(), ref.error(), ref.loadMoreError()]).toEqual(['error', failure, undefined]);
  });

  it('shows the loadMoreError of the current args only', async () => {
    const { query, calls } = queuedPaginatedQuery<string>();
    const { ref, setArgs } = mountPaginated(query, 'one', { keepPreviousData: true });
    calls[0].resolve({ items: ['a', 'b'] });
    await settled();
    ref.loadMore();
    calls[1].reject(failure);
    await settled();

    setArgs('two');
    expect(ref.data()).toEqual(['a', 'b']);
    expect(ref.loadMoreError()).toBeUndefined();

    setArgs('one');
    expect(ref.loadMoreError()).toBe(failure);
  });

  it.each(['items', 'nextPage', 'itemId'] as const)(
    'takes an error thrown by %s as the failure of the load that ran it, and leaves the list as it was',
    async (thrower) => {
      let broken = true;
      const run = <T>(name: typeof thrower, value: T) => {
        if (broken && name === thrower) throw failure;
        return value;
      };
      const query = definePaginatedQuery({
        firstPage: 1,
        handler: async (_args, { page }) => [`${page}a`, `${page}b`],
        items: (result) => run('items', result),
        nextPage: (_result, page) => run('nextPage', page + 1),
        itemId: (item) => run('itemId', item),
      });
      const { ref } = mountPaginated(query, undefined);
      await settled();
      expect([ref.status(), ref.error(), ref.data()]).toEqual(['error', failure, undefined]);
      expect(ref.hasMore()).toBe(false);
      broken = false;
      ref.invalidate();
      await settled();
      const before = ref.lastResult();

      broken = true;
      ref.loadMore();
      await settled();
      expect(ref.loadMoreError()).toBe(failure);
      expect(snapshot(ref)).toEqual(showing('1a', '1b'));
      expect(ref.lastResult()).toBe(before);

      ref.invalidate();
      await settled();
      expect(snapshot(ref)).toEqual({ ...showing('1a', '1b'), error: failure, status: 'error' });

      broken = false;
      ref.loadMore();
      await settled();
      expect(ref.data()).toEqual(['1a', '1b', '2a', '2b']);
    },
  );
});

/** The two items of page `number`, as the server had them at `version`. */
const pageOf = (number: number, version = '') => [`${number}a${version}`, `${number}b${version}`];
/** The items of pages 1 to `count`. */
const pagesUpTo = (count: number, version?: string) =>
  Array.from({ length: count }, (_value, index) => pageOf(index + 1, version)).flat();
/** The skip of each request of a refresh of `count` pages. */
const skipsUpTo = (count: number) => Array.from({ length: count }, (_value, index) => index * 2);
const letters = defineTag<string[]>('letters');

/**
 * Mounts a queued paginated query with `count` full pages loaded. `answer` settles the oldest
 * request not yet answered, and `skips` gives what was asked for after those `count` pages.
 */
async function mountPages(
  count: number,
  options?: Parameters<typeof queuedPaginatedQuery>[0],
  settle: () => Promise<unknown> = settled,
) {
  const queued = queuedPaginatedQuery({ tags: [letters()], ...options });
  const mounted = mountPaginated(queued.query, undefined);
  let answered = 0;
  const answer = async (result: readonly string[] | Error) => {
    const call = queued.calls[answered++];
    if (result instanceof Error) call.reject(result);
    else call.resolve({ items: result });
    await settle();
  };
  const answerPages = async (last: number, version?: string) => {
    for (let number = 1; number <= last; number++) await answer(pageOf(number, version));
  };
  await answer(pageOf(1));
  for (let number = 2; number <= count; number++) {
    mounted.ref.loadMore();
    await answer(pageOf(number));
  }
  const skips = () => queued.pages.slice(count).map(({ skip }) => skip);
  return { ...queued, ...mounted, answer, answerPages, skips };
}

describe('injectPaginatedQuery refreshing', () => {
  it('requests every loaded page in order, one at a time, and changes the whole list once at the end', async () => {
    const { ref, answer, skips } = await mountPages(3);
    const shown = [ref.data(), ref.lastResult()];

    getGyro().invalidate(letters());
    for (const number of [1, 2]) {
      expect(skips()).toEqual(skipsUpTo(number));
      await answer(pageOf(number, '*'));
      expect([ref.data(), ref.lastResult()]).toEqual(shown);
      expect(ref.data()).toBe(shown[0]);
      expect(snapshot(ref)).toEqual({ ...showing(...pagesUpTo(3)), isFetching: true });
    }
    await answer(pageOf(3, '*'));

    expect(snapshot(ref)).toEqual(showing(...pagesUpTo(3, '*')));
    expect(ref.lastResult()).toEqual({ items: pageOf(3, '*') });
    expect(skips()).toEqual([0, 2, 4]);
  });

  it('works each next Page out from the new result before it', async () => {
    let version = 'old';
    const asked: (string | undefined)[] = [];
    const query = definePaginatedQuery({
      // The cast says what a later cursor is, as the first one is missing.
      firstPage: undefined as string | undefined,
      handler: async (_args: unknown, { page }) => {
        asked.push(page);
        return { items: [page ?? 'first'], next: `after ${page ?? version}` };
      },
      items: ({ items }) => items,
      nextPage: ({ next }) => next,
    });
    const { ref } = mountPaginated(query, undefined);
    await settled();
    ref.loadMore();
    await settled();
    version = 'new';

    ref.invalidate();
    await settled();
    ref.loadMore();
    await settled();

    expect(asked).toEqual([undefined, 'after old', undefined, 'after new', 'after after new']);
  });

  it('repeats and misses no item after an insert or a delete on the server', async () => {
    let server = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
    const query = definePaginatedQuery({
      firstPage: 0,
      handler: async (_args: unknown, { page }) => server.slice(page, page + 2),
      items: (result) => result,
      nextPage: (result, skip) => (result.length < 2 ? undefined : skip + 2),
    });
    const { ref } = mountPaginated(query, undefined);
    await settled();
    for (let more = 0; more < 2; more++) {
      ref.loadMore();
      await settled();
    }

    server = ['new', ...server];
    ref.invalidate();
    await settled();
    expect(ref.data()).toEqual(['new', 'a', 'b', 'c', 'd', 'e']);

    server = server.filter((item) => item !== 'b');
    ref.invalidate();
    await settled();
    expect(ref.data()).toEqual(['new', 'a', 'c', 'd', 'e', 'f']);
  });

  it.each([1, 2, 3])(
    'keeps the whole old list and shows the error when page %i fails, then recovers all of it',
    async (failing) => {
      const { ref, answer, answerPages, skips } = await mountPages(3);
      const shown = ref.data();
      const failure = new Error('Server error');

      ref.invalidate();
      await answerPages(failing - 1, '*');
      await answer(failure);

      expect(ref.data()).toBe(shown);
      expect(ref.lastResult()).toEqual({ items: pageOf(3) });
      expect(snapshot(ref)).toEqual({
        ...showing(...pagesUpTo(3)),
        error: failure,
        status: 'error',
      });
      expect(skips()).toEqual(skipsUpTo(failing));

      ref.invalidate();
      await answerPages(3, '*');
      expect(snapshot(ref)).toEqual(showing(...pagesUpTo(3, '*')));
      expect(skips()).toEqual([...skipsUpTo(failing), 0, 2, 4]);
    },
  );

  it('stops at the new end of a list that became shorter, and asks for no more pages than that after', async () => {
    const { ref, answer, skips } = await mountPages(3);

    ref.invalidate();
    await answer(pageOf(1, '*'));
    await answer(['last']);

    expect(snapshot(ref)).toEqual({ ...showing('1a*', '1b*', 'last'), hasMore: false });
    expect(skips()).toEqual([0, 2]);

    ref.invalidate();
    await answer(pageOf(1));
    await answer(pageOf(2));
    // It has grown again since, so there is more to load.
    expect(snapshot(ref)).toEqual(showing(...pagesUpTo(2)));
    expect(skips()).toEqual([0, 2, 0, 2]);
  });

  it.each(['succeeds', 'fails'])(
    'makes a loadMore() during a refresh wait, and loads the page once the refresh %s',
    async (outcome) => {
      const { ref, answer, answerPages, skips } = await mountPages(2);
      const failure = new Error('Server error');
      ref.invalidate();

      ref.loadMore();
      expect(ref.isLoadingMore()).toBe(true);
      await answer(pageOf(1, '*'));
      ref.loadMore();
      expect(skips()).toEqual([0, 2]);
      expect(ref.isLoadingMore()).toBe(true);
      await answer(outcome === 'fails' ? failure : pageOf(2, '*'));

      const after =
        outcome === 'fails'
          ? { ...showing(...pagesUpTo(2)), error: failure, status: 'error' }
          : showing(...pagesUpTo(2, '*'));
      expect(snapshot(ref)).toEqual({ ...after, isFetching: true, isLoadingMore: true });
      expect(skips()).toEqual([0, 2, 4]);
      await answer(pageOf(3, '*'));
      expect(snapshot(ref)).toEqual({ ...after, data: [...after.data, ...pageOf(3, '*')] });
      expect(skips()).toHaveLength(3);

      // The new page counts as loaded.
      ref.invalidate();
      await answerPages(3);
      expect(snapshot(ref)).toEqual(showing(...pagesUpTo(3)));
      expect(skips()).toEqual([0, 2, 4, 0, 2, 4]);
    },
  );

  it('drops a waiting next page when the refresh finds the end of the list', async () => {
    const { ref, answer, skips } = await mountPages(2);
    ref.invalidate();
    ref.loadMore();

    await answer(['last']);

    expect(snapshot(ref)).toEqual({ ...showing('last'), hasMore: false });
    expect(skips()).toEqual([0]);
  });

  it('lands a next page that was invalidated while it loaded, then refreshes every page once, the new one included', async () => {
    const { ref, answer, answerPages, skips } = await mountPages(2);
    ref.loadMore();
    getGyro().invalidate(letters());
    getGyro().invalidate(letters());
    expect(skips()).toEqual([4]);

    await answer(pageOf(3));
    expect(snapshot(ref)).toEqual({ ...showing(...pagesUpTo(3)), isFetching: true });
    await answerPages(3, '*');

    expect(snapshot(ref)).toEqual(showing(...pagesUpTo(3, '*')));
    expect(skips()).toEqual([4, 0, 2, 4]);
  });

  it('still refreshes the loaded pages when the next page that was invalidated fails', async () => {
    const { ref, answer, answerPages, skips } = await mountPages(2);
    ref.loadMore();
    ref.invalidate();

    await answer(new Error('Server error'));
    await answerPages(2, '*');

    expect(snapshot(ref)).toEqual(showing(...pagesUpTo(2, '*')));
    expect(skips()).toEqual([4, 0, 2]);
  });

  it.each(['loadMore() first', 'the invalidation first'])(
    'loads the next page before the Trailing Refetch, which then covers it, with %s',
    async (order) => {
      const { ref, answer, answerPages, skips } = await mountPages(2);
      ref.invalidate();
      const both = [() => ref.loadMore(), () => ref.invalidate()];
      for (const run of order === 'loadMore() first' ? both : both.reverse()) run();

      await answerPages(2, '*');
      expect(skips()).toEqual([0, 2, 4]);
      await answer(pageOf(3, '*'));
      expect(snapshot(ref)).toEqual({ ...showing(...pagesUpTo(3, '*')), isFetching: true });
      await answerPages(3, '!');

      expect(snapshot(ref)).toEqual(showing(...pagesUpTo(3, '!')));
      expect(skips()).toEqual([0, 2, 4, 0, 2, 4]);
    },
  );

  it('marks a list nobody shows stale with no request, then shows it at once on return and refreshes every page', async () => {
    const { query, fixture, answerPages, skips } = await mountPages(3);
    fixture.destroy();
    getGyro().invalidate(letters());
    await settled();
    expect(skips()).toEqual([]);

    const { ref } = mountPaginated(query, undefined);
    expect(snapshot(ref)).toEqual({ ...showing(...pagesUpTo(3)), isFetching: true });
    await answerPages(3, '*');

    expect(snapshot(ref)).toEqual(showing(...pagesUpTo(3, '*')));
    expect(skips()).toEqual([0, 2, 4]);
  });

  it('finishes a refresh the last component left, and drops the next page waiting for it', async () => {
    const { query, fixture, ref: left, answerPages, skips } = await mountPages(2);
    left.invalidate();
    left.loadMore();
    fixture.destroy();
    // Back before the refresh is done: what was waiting stays dropped.
    const { ref } = mountPaginated(query, undefined);
    expect(ref.isLoadingMore()).toBe(false);

    await answerPages(2, '*');

    expect(snapshot(ref)).toEqual(showing(...pagesUpTo(2, '*')));
    expect(skips()).toEqual([0, 2]);
  });

  it('keeps a next page waiting while another component still shows the list', async () => {
    const { query, fixture, ref: left, answerPages, skips } = await mountPages(2);
    const { ref } = mountPaginated(query, undefined);
    left.invalidate();
    left.loadMore();
    fixture.destroy();

    await answerPages(2, '*');

    expect(ref.isLoadingMore()).toBe(true);
    expect(skips()).toEqual([0, 2, 4]);
  });

  it('lands a next page the last component left, and leaves the list stale if it was invalidated meanwhile', async () => {
    const { query, fixture, ref: left, answer, skips } = await mountPages(1);
    left.loadMore();
    fixture.destroy();
    getGyro().invalidate(letters());
    await answer(pageOf(2));
    expect(skips()).toEqual([2]);

    const { ref } = mountPaginated(query, undefined);

    expect(snapshot(ref)).toEqual({ ...showing(...pagesUpTo(2)), isFetching: true });
    expect(skips()).toEqual([2, 0]);
  });

  it('refreshes a list in error that is reopened while a next page loads, once that page is in', async () => {
    const { query, fixture, ref: left, answer, answerPages, skips } = await mountPages(2);
    left.invalidate();
    await answer(new Error('Server error'));
    left.loadMore();
    fixture.destroy();

    const { ref } = mountPaginated(query, undefined);
    expect(ref.isLoadingMore()).toBe(true);
    expect(skips()).toEqual([0, 4]);
    await answer(pageOf(3));
    await answerPages(3, '*');

    expect(snapshot(ref)).toEqual(showing(...pagesUpTo(3, '*')));
    expect(skips()).toEqual([0, 4, 0, 2, 4]);
  });

  it('adds no refresh for a component that joins while a refresh, or the next page of a fresh list, is running', async () => {
    const { query, ref, answer, answerPages, skips } = await mountPages(2);
    ref.invalidate();
    mountPaginated(query, undefined);
    await answerPages(2, '*');
    ref.loadMore();
    mountPaginated(query, undefined);
    await answer(pageOf(3, '*'));

    expect(snapshot(ref)).toEqual(showing(...pagesUpTo(3, '*')));
    expect(skips()).toEqual([0, 2, 4]);
  });

  it('sends no further page request once the list is evicted mid-refresh', async () => {
    TestBed.configureTestingModule({ providers: [provideGyro({ maxIdleEntries: 0 })] });
    const { fixture, ref, answer, skips } = await mountPages(3);
    ref.invalidate();
    ref.loadMore();
    fixture.destroy();

    await answer(pageOf(1, '*'));

    expect(skips()).toEqual([0]);
  });

  it('sends no further page request once reset() ran mid-refresh', async () => {
    const { ref, answer, signals, skips } = await mountPages(3);
    ref.invalidate();
    ref.loadMore();
    await answer(pageOf(1, '*'));

    getGyro().reset();
    expect(signals.at(-1)?.aborted).toBe(true);
    await answer(pageOf(2, '*'));

    expect(skips()).toEqual([0, 2]);
    expect(snapshot(ref)).toEqual({
      ...showing(),
      data: undefined,
      status: 'idle',
      hasMore: false,
    });
  });

  it('applies each update made mid-refresh exactly once, over the refreshed pages and the next page after them', async () => {
    const { ref, answer, skips } = await mountPages(2);
    const add = (item: string) => getGyro().update(letters(), (items) => [item, ...items]);
    ref.invalidate();
    ref.loadMore();
    add('x');
    await answer(pageOf(1, '*'));
    add('y');
    expect(ref.data()).toEqual(['y', 'x', ...pagesUpTo(2)]);

    await answer(pageOf(2, '*'));
    expect(ref.data()).toEqual(['y', 'x', ...pagesUpTo(2, '*')]);
    add('z');
    await answer(pageOf(3, '*'));

    expect(ref.data()).toEqual(['z', 'y', 'x', ...pagesUpTo(3, '*')]);
    expect(skips()).toEqual([0, 2, 4]);
  });
});

/** A mutation whose calls the test settles by hand, making `optimistic`'s change meanwhile. */
function mountOptimistic(optimistic: (ctx: OptimisticContext) => void) {
  const save = deferred<string>();
  const { ref } = mountMutation(
    defineMutation({
      handler: () => save.promise,
      optimistic: (_args, ctx) => optimistic(ctx),
    }),
  );
  /** Ends the call as `outcome` says, and lets what follows from it run. */
  const settle = async (outcome: 'success' | 'failure') => {
    if (outcome === 'success') save.resolve('saved');
    else save.reject(new Error('rejected'));
    await settled();
  };
  return { mutate: () => ref.mutate(), settle };
}

describe('injectPaginatedQuery changed from outside', () => {
  const outcomes = ['success', 'failure'] as const;

  it('takes its definition in update and getQueryData, typed as the flat list and the args, and not in setQueryData', () => {
    const { query } = queuedPaginatedQuery<{ status: string }>();
    const { query: noArgs } = queuedPaginatedQuery();
    const gyro = getGyro();

    // Compile-time inference and rejection checks; nothing is cached, so no function runs.
    gyro.update(query, (items, args) => {
      expectTypeOf(items).toEqualTypeOf<string[]>();
      expectTypeOf(args).toEqualTypeOf<{ status: string }>();
      return items;
    });
    gyro.update(noArgs, (items, args) => {
      expectTypeOf(args).toEqualTypeOf<void>();
      return items;
    });
    expectTypeOf(gyro.getQueryData(query, { status: 'open' })).toEqualTypeOf<
      string[] | undefined
    >();
    expectTypeOf(gyro.getQueryData(noArgs)).toEqualTypeOf<string[] | undefined>();
    void (() => {
      // @ts-expect-error rejects items of another type
      gyro.update(query, () => [1]);
      // @ts-expect-error rejects a Page Result, as the cache holds the list
      gyro.update(query, (items) => ({ items }));
      // @ts-expect-error a query with args requires them
      gyro.getQueryData(query);
      // @ts-expect-error rejects wrong args
      gyro.getQueryData(query, 'open');
      // @ts-expect-error a hand-written list has no Page to continue from
      gyro.setQueryData(noArgs, ['a']);
      // @ts-expect-error nor has one for args
      gyro.setQueryData(query, { status: 'open' }, ['a']);
    });
    defineMutation({
      handler: async () => 'saved',
      optimistic: (_args, ctx) => {
        ctx.update(query, (items, { status }) => [...items, status]);
        expectTypeOf(ctx.getQueryData(noArgs)).toEqualTypeOf<string[] | undefined>();
      },
    });
    defineChannel<string>({
      connect: () => undefined,
      onEvent: (item, ctx) => ctx.update(noArgs, (items) => [item, ...items]),
    });
  });

  it('runs an update by its definition on the flat list of every args value, and reads each back, with no request', async () => {
    const { query, calls } = queuedPaginatedQuery<string>();
    const { ref } = mountPaginated(query, 'one');
    const { ref: other } = mountPaginated(query, 'two');
    calls[0].resolve({ items: pageOf(1) });
    calls[1].resolve({ items: ['c'] });
    await settled();
    ref.loadMore();
    calls[2].resolve({ items: pageOf(2) });
    await settled();
    const gyro = getGyro();

    gyro.update(query, (items, args) => [args, ...items]);

    expect(ref.data()).toEqual(['one', ...pagesUpTo(2)]);
    expect(other.data()).toEqual(['two', 'c']);
    expect(gyro.getQueryData(query, 'one')).toBe(ref.data());
    expect(gyro.getQueryData(query, 'three')).toBeUndefined();
    expect(snapshot(ref)).toEqual(showing('one', ...pagesUpTo(2)));
    expect(calls).toHaveLength(3);
  });

  it('is reached with a plain list by one update by Typed Tag, but not as invalidation only', async () => {
    const plain = queuedQuery<string[]>([letters()]);
    const { ref: list } = mountQuery(plain.query);
    plain.calls[0].resolve(['1b', 'z']);
    const { ref } = await mountPages(2);
    const joined = queuedPaginatedQuery({ tags: [invalidationOnly(letters())] });
    const { ref: skipped } = mountPaginated(joined.query, undefined);
    joined.calls[0].resolve({ items: ['1b'] });
    await settled();

    getGyro().update(letters(), (items) => items.filter((item) => item !== '1b'));

    expect(list.data()).toEqual(['z']);
    expect(ref.data()).toEqual(['1a', ...pageOf(2)]);
    expect(skipped.data()).toEqual(['1b']);
  });

  it('reads back the flat list, with a pending update only inside an optimistic hook', async () => {
    const { query } = await mountPages(2);
    const seen: unknown[] = [];
    const { mutate } = mountOptimistic((ctx) => {
      ctx.update(query, (items) => ['new', ...items]);
      seen.push(ctx.getQueryData(query));
    });

    mutate();

    expect(seen).toEqual([['new', ...pagesUpTo(2)]]);
    expect(getGyro().getQueryData(query)).toEqual(pagesUpTo(2));
  });

  it.each([
    { change: 'insert', update: (items: string[]) => ['new', ...items] },
    { change: 'delete', update: () => [] },
  ])(
    'keeps hasMore, lastResult and the next page asked for through an optimistic $change',
    async ({ update }) => {
      const { query, ref, answer, answerPages, skips } = await mountPages(2);
      const { lastResult } = ref;
      const before = lastResult();
      const { mutate, settle } = mountOptimistic((ctx) => ctx.update(query, update));

      mutate();
      expect(ref.data()).toEqual(update(pagesUpTo(2)));
      expect([ref.hasMore(), lastResult()]).toEqual([true, before]);
      ref.loadMore();
      expect(skips()).toEqual([4]);
      await answer(pageOf(3));
      expect(ref.data()).toEqual(update(pagesUpTo(3)));

      await settle('success');
      expect([ref.hasMore(), lastResult()]).toEqual([true, { items: pageOf(3) }]);
      // Asked for while the change is part of the list.
      ref.loadMore();
      await answerPages(3, '*');
      expect(skips()).toEqual([4, 0, 2, 4, 6]);
    },
  );

  it.each(outcomes)(
    'shows an optimistic change once over the next page when it settles as a %s while that loads, then refreshes',
    async (outcome) => {
      const { query, ref, answer, answerPages, skips } = await mountPages(2);
      const { mutate, settle } = mountOptimistic((ctx) =>
        ctx.update(query, (items) => ['new', ...items]),
      );
      const added = outcome === 'success' ? ['new'] : [];
      ref.loadMore();
      mutate();
      expect(snapshot(ref)).toEqual({
        ...showing('new', ...pagesUpTo(2)),
        isFetching: true,
        isLoadingMore: true,
      });

      await settle(outcome);
      expect(ref.data()).toEqual([...added, ...pagesUpTo(2)]);
      expect(skips()).toEqual([4]);
      await answer(pageOf(3));
      expect(snapshot(ref)).toEqual({
        ...showing(...added, ...pagesUpTo(3)),
        isFetching: true,
      });

      await answerPages(3, '*');
      expect(snapshot(ref)).toEqual(showing(...pagesUpTo(3, '*')));
      expect(skips()).toEqual([4, 0, 2, 4]);
    },
  );

  it.each(outcomes)(
    'shows an optimistic change once over the refreshed pages when it settles as a %s between two of them, then refreshes again',
    async (outcome) => {
      const { query, ref, answer, answerPages, skips } = await mountPages(2);
      const { mutate, settle } = mountOptimistic((ctx) =>
        ctx.update(query, (items) => ['new', ...items]),
      );
      const added = outcome === 'success' ? ['new'] : [];
      ref.invalidate();
      mutate();
      await answer(pageOf(1, '*'));
      expect(ref.data()).toEqual(['new', ...pagesUpTo(2)]);

      await settle(outcome);
      expect(ref.data()).toEqual([...added, ...pagesUpTo(2)]);
      await answer(pageOf(2, '*'));
      expect(snapshot(ref)).toEqual({
        ...showing(...added, ...pagesUpTo(2, '*')),
        isFetching: true,
      });

      await answerPages(2, '!');
      expect(snapshot(ref)).toEqual(showing(...pagesUpTo(2, '!')));
      expect(skips()).toEqual([0, 2, 0, 2]);
    },
  );

  it.each(outcomes)(
    'keeps an optimistic change on top of a refresh and a next page that land before it settles as a %s',
    async (outcome) => {
      const { query, ref, answer, answerPages } = await mountPages(1);
      const { mutate, settle } = mountOptimistic((ctx) =>
        ctx.update(query, (items) => ['new', ...items]),
      );
      mutate();
      ref.invalidate();
      ref.loadMore();

      await answer(pageOf(1, '*'));
      expect(ref.data()).toEqual(['new', ...pagesUpTo(1, '*')]);
      await answer(pageOf(2, '*'));
      expect(snapshot(ref)).toEqual(showing('new', ...pagesUpTo(2, '*')));

      await settle(outcome);
      const added = outcome === 'success' ? ['new'] : [];
      expect(ref.data()).toEqual([...added, ...pagesUpTo(2, '*')]);
      await answerPages(2, '!');
      expect(snapshot(ref)).toEqual(showing(...pagesUpTo(2, '!')));
    },
  );

  it('changes an item that arrives with the next page after the change to it was saved, and refreshes that guess', async () => {
    const { query, ref, answer, skips } = await mountPages(1);
    const { mutate, settle } = mountOptimistic((ctx) =>
      ctx.update(query, (items) => items.map((item) => (item === '2a' ? 'edited' : item))),
    );
    ref.loadMore();
    mutate();
    await settle('success');
    expect(skips()).toEqual([2]);

    await answer(pageOf(2));

    expect(ref.data()).toEqual([...pageOf(1), 'edited', '2b']);
    expect(skips()).toEqual([2, 0]);
  });

  it('keeps an update made while a next page loads when that page fails, and does not repeat it on the retry', async () => {
    const { query, ref, answer, skips } = await mountPages(1);
    ref.loadMore();
    getGyro().update(query, (items) => ['new', ...items]);

    await answer(new Error('Server error'));
    expect(ref.data()).toEqual(['new', ...pageOf(1)]);
    ref.loadMore();
    await answer(pageOf(2));

    expect(snapshot(ref)).toEqual(showing('new', ...pagesUpTo(2)));
    expect(skips()).toEqual([2, 2]);
  });
});

describe('injectPaginatedQuery polling', () => {
  const settle = () => vi.advanceTimersByTimeAsync(0);
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('refreshes every loaded page, then counts a full interval from the last one', async () => {
    const { ref, answerPages, skips } = await mountPages(3, { pollIntervalMs: 1000 }, settle);

    await vi.advanceTimersByTimeAsync(1000);
    await answerPages(3, '*');
    expect(snapshot(ref)).toEqual(showing(...pagesUpTo(3, '*')));
    expect(skips()).toEqual([0, 2, 4]);

    await vi.advanceTimersByTimeAsync(999);
    expect(skips()).toHaveLength(3);
    await vi.advanceTimersByTimeAsync(1);
    expect(skips()).toEqual([0, 2, 4, 0]);
  });

  it('runs a poll that comes due while a next page loads right after it, covering that page', async () => {
    const { ref, answer, answerPages, skips } = await mountPages(
      2,
      { pollIntervalMs: 1000 },
      settle,
    );
    ref.loadMore();
    await vi.advanceTimersByTimeAsync(5000);
    expect(skips()).toEqual([4]);

    await answer(pageOf(3));
    await answerPages(3, '*');

    expect(snapshot(ref)).toEqual(showing(...pagesUpTo(3, '*')));
    expect(skips()).toEqual([4, 0, 2, 4]);
  });

  it('counts from the refresh, not from the next page that waited for it', async () => {
    const { ref, answer, answerPages, skips } = await mountPages(
      1,
      { pollIntervalMs: 1000 },
      settle,
    );
    ref.invalidate();
    ref.loadMore();
    await answerPages(1, '*');
    await vi.advanceTimersByTimeAsync(600);
    await answer(pageOf(2, '*'));

    await vi.advanceTimersByTimeAsync(399);
    expect(skips()).toEqual([0, 2]);
    await vi.advanceTimersByTimeAsync(1);

    expect(skips()).toEqual([0, 2, 0]);
  });

  it('starts no refresh in a hidden tab, not even after a next page, and refreshes every page once visible again', async () => {
    let visibility: DocumentVisibilityState = 'visible';
    const spy = vi
      .spyOn(TestBed.inject(DOCUMENT), 'visibilityState', 'get')
      .mockImplementation(() => visibility);
    const show = (next: DocumentVisibilityState) => {
      visibility = next;
      TestBed.inject(DOCUMENT).dispatchEvent(new Event('visibilitychange'));
    };
    try {
      const { ref, answer, answerPages, skips } = await mountPages(
        1,
        { pollIntervalMs: 1000 },
        settle,
      );
      ref.loadMore();
      show('hidden');
      await vi.advanceTimersByTimeAsync(3000);
      await answer(pageOf(2));
      await vi.advanceTimersByTimeAsync(3000);
      expect(snapshot(ref)).toEqual(showing(...pagesUpTo(2)));
      expect(skips()).toEqual([2]);

      show('visible');
      await answerPages(2, '*');

      expect(snapshot(ref)).toEqual(showing(...pagesUpTo(2, '*')));
      expect(skips()).toEqual([2, 0, 2]);
    } finally {
      spy.mockRestore();
    }
  });
});

describe('injectPaginatedQuery moving between lists', () => {
  /** Mounts the list `one` with `['a', 'b']` loaded, by a ref with `options`. */
  async function mountOne(options?: QueryOptions) {
    const queued = queuedPaginatedQuery<string>();
    const mounted = mountPaginated(queued.query, 'one', options);
    queued.calls[0].resolve({ items: ['a', 'b'] });
    await settled();
    return { ...queued, ...mounted };
  }

  it('adds a next page and an update to the previous list still on screen, and shows none of its paging', async () => {
    const { query, ref, calls, setArgs } = await mountOne({ keepPreviousData: true });
    ref.loadMore();
    setArgs('two');
    const pending = { status: 'pending', isFetching: true, hasMore: false };
    expect(snapshot(ref)).toEqual({ ...showing('a', 'b'), ...pending });

    calls[1].resolve({ items: ['c', 'd'], total: 9 });
    await settled();
    getGyro().update(query, (items, args) => [`new in ${args}`, ...items]);
    expect(snapshot(ref)).toEqual({ ...showing('new in one', 'a', 'b', 'c', 'd'), ...pending });
    expect(ref.lastResult()?.total).toBe(9);

    // The update reached the new list too, whose first page was still on its way.
    calls[2].resolve({ items: ['y', 'z'] });
    await settled();
    expect(snapshot(ref)).toEqual(showing('new in two', 'y', 'z'));
    expect(ref.lastResult()).toEqual({ items: ['y', 'z'] });
  });

  it.each(['SKIP', 'reset()'])('drops the previous list and its last result on %s', async (by) => {
    const { ref, setArgs } = await mountOne({ keepPreviousData: true });
    setArgs('two');
    expect(ref.data()).toEqual(['a', 'b']);

    if (by === 'SKIP') setArgs(SKIP);
    else getGyro().reset();
    expect([ref.status(), ref.data(), ref.lastResult()]).toEqual(['idle', undefined, undefined]);

    setArgs('three');
    expect([ref.status(), ref.data(), ref.lastResult()]).toEqual(['pending', undefined, undefined]);
    expect(ref.isLoading()).toBe(true);
  });

  it('starts an evicted list over from its first page, under the longer one kept on screen', async () => {
    TestBed.configureTestingModule({ providers: [provideGyro({ maxIdleEntries: 0 })] });
    const { ref, calls, pages, setArgs } = await mountOne({ keepPreviousData: true });
    ref.loadMore();
    calls[1].resolve({ items: ['c', 'd'] });
    await settled();
    setArgs('two');

    setArgs('one');
    expect(snapshot(ref)).toEqual({
      ...showing('a', 'b', 'c', 'd'),
      status: 'pending',
      isFetching: true,
      hasMore: false,
    });
    expect(pages.at(-1)).toEqual({ skip: 0, take: 2 });

    calls[3].resolve({ items: ['a', 'b'] });
    await settled();
    expect(snapshot(ref)).toEqual(showing('a', 'b'));
    ref.loadMore();
    expect(pages.at(-1)).toEqual({ skip: 2, take: 2 });
  });

  it('lets two components on one list each follow their own options and args', async () => {
    const { query, ref: keeping, calls, setArgs } = await mountOne({ keepPreviousData: true });
    const plain = mountPaginated(query, 'one');
    keeping.loadMore();

    setArgs('two');
    plain.setArgs('two');
    expect(keeping.data()).toEqual(['a', 'b']);
    expect(plain.ref.data()).toBeUndefined();
    expect([keeping.isLoading(), plain.ref.isLoading()]).toEqual([false, true]);
    expect(calls).toHaveLength(3);

    plain.setArgs('one');
    expect(plain.ref.isLoadingMore()).toBe(true);
    expect(keeping.isLoadingMore()).toBe(false);
    calls[1].resolve({ items: ['c', 'd'] });
    await settled();
    expect(snapshot(plain.ref)).toEqual(showing('a', 'b', 'c', 'd'));
    expect(calls).toHaveLength(3);
  });

  it('lands a next page left on SKIP, and drops one that was waiting', async () => {
    const { ref, calls, pages, setArgs } = await mountOne();
    ref.loadMore();
    setArgs(SKIP);
    expect(ref.isLoadingMore()).toBe(false);
    calls[1].resolve({ items: ['c', 'd'] });
    await settled();
    expect(ref.data()).toBeUndefined();
    setArgs('one');
    expect(snapshot(ref)).toEqual(showing('a', 'b', 'c', 'd'));

    ref.invalidate();
    ref.loadMore();
    setArgs(SKIP);
    setArgs('one');
    calls[2].resolve({ items: ['a', 'b'] });
    await settled();
    calls[3].resolve({ items: ['c', 'd'] });
    await settled();

    expect(snapshot(ref)).toEqual(showing('a', 'b', 'c', 'd'));
    expect(pages.map(({ skip }) => skip)).toEqual([0, 2, 0, 2]);
  });
});
