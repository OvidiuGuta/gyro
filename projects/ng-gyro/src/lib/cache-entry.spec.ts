import { computed, signal } from '@angular/core';
import { type AffectedEntries, CacheEntry, type CacheUpdate, toCacheUpdate } from './cache-entry';
import { defineQuery } from './query';
import { defineTag } from './tag';

/** Any query definition: matching targets to entries is the engine's job, not the entry's. */
const target = defineQuery({ handler: async () => undefined });

/**
 * An entry whose fetches the test starts and lands by hand, as the engine would, with the pending
 * updates that target it and the errors it reports.
 */
function createEntry<TData>(args?: unknown) {
  const pending = signal<readonly CacheUpdate[]>([]);
  const errors: unknown[] = [];
  const entry = new CacheEntry<TData>(
    args,
    () => Promise.reject(new Error("run is the engine's to call")),
    [],
    undefined,
    () => undefined,
    pending,
    (error) => errors.push(error),
  );
  /** Adds a pending update, as a mutation call of its own would. */
  const addPending = (fn: (data: TData, args: unknown) => TData) => {
    const affected: AffectedEntries = new Set();
    const cacheUpdate = toCacheUpdate(target, fn, affected);
    pending.update((updates) => [...updates, cacheUpdate]);
    return Object.assign(cacheUpdate, { affected });
  };
  const removePending = (cacheUpdate: CacheUpdate) =>
    pending.update((updates) => updates.filter((other) => other !== cacheUpdate));
  const startFetch = () => entry.isFetching.set(true);
  const landFetch = (data: TData) => {
    entry.land(data);
    entry.isFetching.set(false);
  };
  const update = (fn: (data: TData) => TData) => entry.prepareUpdate(toCacheUpdate(target, fn))();
  const failFetch = (error: unknown) => {
    entry.fail(error);
    entry.isFetching.set(false);
  };
  return { entry, errors, startFetch, landFetch, failFetch, update, addPending, removePending };
}

describe('CacheEntry', () => {
  it('shows a written value as fresh, successful data', () => {
    vi.useFakeTimers({ now: 5_000 });
    try {
      const { entry } = createEntry<string>();
      entry.fail(new Error('earlier failure'));
      entry.stale = true;

      entry.write('written');

      expect(entry.serverData()).toBe('written');
      expect(entry.status()).toBe('success');
      expect(entry.error()).toBeUndefined();
      expect(entry.stale).toBe(false);
      expect(entry.lastSettledAt).toBe(5_000);
    } finally {
      vi.useRealTimers();
    }
  });

  it('puts a value written during a fetch on top of its result, null and undefined included', () => {
    for (const value of ['written', null, undefined]) {
      const { entry, startFetch, landFetch } = createEntry<string | null | undefined>();

      startFetch();
      entry.write(value);
      landFetch('fetched');

      expect(entry.serverData()).toBe(value);
    }
  });

  it("applies updates made during a fetch to its result in the order they were made, keeping the fetch's other changes", () => {
    const { entry, startFetch, landFetch, update } = createEntry<string[]>();
    entry.write(['cached']);
    startFetch();
    update((data) => [...data, 'first']);
    update((data) => [...data, 'second']);
    expect(entry.serverData()).toEqual(['cached', 'first', 'second']);

    landFetch(['fetched']);

    expect(entry.serverData()).toEqual(['fetched', 'first', 'second']);
  });

  it('applies writes and updates made during a fetch in the order they were made', () => {
    const { entry, startFetch, landFetch, update } = createEntry<string[]>();
    startFetch();
    update((data) => [...data, 'before the write']);
    entry.write(['written']);
    update((data) => [...data, 'after the write']);
    expect(entry.serverData()).toEqual(['written', 'after the write']);

    landFetch(['fetched']);

    expect(entry.serverData()).toEqual(['written', 'after the write']);
  });

  it('changes nothing until a prepared update is committed', () => {
    const { entry, startFetch, landFetch } = createEntry<string>();
    entry.write('cached');
    startFetch();

    const commit = entry.prepareUpdate(toCacheUpdate(target, (data: string) => `${data} updated`));
    expect(entry.serverData()).toBe('cached');

    commit();
    expect(entry.serverData()).toBe('cached updated');
    landFetch('fetched');
    expect(entry.serverData()).toBe('fetched updated');
  });

  it('changes only the data on an update, not status, error, staleness or the last settlement', () => {
    const { entry, update } = createEntry<string>();
    const failure = new Error('earlier failure');
    entry.write('cached');
    entry.fail(failure);
    entry.stale = true;
    const settledAt = entry.lastSettledAt;

    update((data) => `${data} updated`);

    expect(entry.serverData()).toBe('cached updated');
    expect(entry.status()).toBe('error');
    expect(entry.error()).toBe(failure);
    expect(entry.stale).toBe(true);
    expect(entry.lastSettledAt).toBe(settledAt);
  });

  it('keeps the old reference when an update returns an array of the same items, and takes any other result', () => {
    const { entry, update } = createEntry<{ id: string }[]>();
    const cached = [{ id: '1' }, { id: '2' }];
    entry.write(cached);

    update((data) => data.map((item) => item));
    expect(entry.serverData()).toBe(cached);

    update((data) => data.filter((item) => item.id !== '2'));
    expect(entry.serverData()).toEqual([{ id: '1' }]);

    update((data) => [...data, { id: '3' }]);
    expect(entry.serverData()).toEqual([{ id: '1' }, { id: '3' }]);

    update((data) => data.map((item) => ({ ...item, id: `${item.id}!` })));
    expect(entry.serverData()).toEqual([{ id: '1!' }, { id: '3!' }]);
  });

  it('runs an update on null data, but never on missing data, whether nothing is loaded or a fetch lands undefined', () => {
    const { entry, startFetch, landFetch, update } = createEntry<string | null | undefined>();
    const seen = vi.fn((data: string | null | undefined) => `${data} updated`);

    update(seen);
    startFetch();
    update(seen);
    landFetch(undefined);
    expect(seen).not.toHaveBeenCalled();
    expect(entry.serverData()).toBeUndefined();

    entry.write(null);
    update(seen);
    expect(seen).toHaveBeenCalledExactlyOnceWith(null, undefined);
    expect(entry.serverData()).toBe('null updated');
  });

  it('forgets an update made with no data and no running fetch', () => {
    const { entry, startFetch, landFetch, update } = createEntry<string>();
    update((data) => `${data} updated`);

    startFetch();
    landFetch('fetched');

    expect(entry.serverData()).toBe('fetched');
  });

  it('skips an update that throws on the landing data, applies the others, and reports its error', () => {
    const { entry, errors, startFetch, landFetch, update } = createEntry<string[]>();
    const bug = new Error('unexpected data');
    startFetch();
    update((data) => [...data, 'first']);
    update(() => {
      throw bug;
    });
    update((data) => [...data, 'third']);

    landFetch(['fetched']);

    expect(errors).toEqual([bug]);
    expect(entry.serverData()).toEqual(['fetched', 'first', 'third']);
    expect(entry.status()).toBe('success');
    expect(entry.error()).toBeUndefined();
  });

  it('lets a fetch started after the write replace the written value', () => {
    const { entry, startFetch, landFetch } = createEntry<string>();
    entry.write('written');

    startFetch();
    landFetch('fetched');

    expect(entry.serverData()).toBe('fetched');
  });

  it('forgets the writes made during a fetch once it lands, so the next fetch replaces them', () => {
    const { entry, startFetch, landFetch } = createEntry<string>();
    startFetch();
    entry.write('written');
    landFetch('first fetch');

    startFetch();
    landFetch('second fetch');

    expect(entry.serverData()).toBe('second fetch');
  });

  it('keeps the written value when the fetch fails, and forgets the write for the next fetch', () => {
    const { entry, startFetch, landFetch, failFetch } = createEntry<string>();
    const failure = new Error('boom');
    startFetch();
    entry.write('written');
    failFetch(failure);

    expect(entry.serverData()).toBe('written');
    expect(entry.status()).toBe('error');
    expect(entry.error()).toBe(failure);

    startFetch();
    landFetch('recovered');

    expect(entry.serverData()).toBe('recovered');
    expect(entry.status()).toBe('success');
    expect(entry.error()).toBeUndefined();
  });

  it('shows the pending updates over the server data in order, each with the entry args, and leaves the server data as it was', () => {
    const { entry, addPending, removePending } = createEntry<string[]>('args');
    addPending((data) => [...data, 'too early']);
    expect(entry.data()).toBeUndefined();
    entry.write(['server']);

    const second = addPending((data, args) => [...data, `second ${args}`]);
    expect(entry.data()).toEqual(['server', 'too early', 'second args']);
    expect(entry.serverData()).toEqual(['server']);

    entry.write(['newer']);
    expect(entry.data()).toEqual(['newer', 'too early', 'second args']);
    removePending(second);
    expect(entry.data()).toEqual(['newer', 'too early']);
  });

  it('notes itself as affected only by the pending updates that change its data, keeping the reference otherwise', () => {
    const { entry, addPending } = createEntry<{ id: string }[]>();
    const cached = [{ id: '1' }];
    entry.write(cached);

    const unchanged = addPending((data) => data.map((item) => item));
    expect(entry.data()).toBe(cached);
    expect(unchanged.affected).toEqual(new Set());

    const changed = addPending((data) => [...data, { id: '2' }]);
    expect(entry.data()).toHaveLength(2);
    expect(changed.affected).toEqual(new Set([entry]));
    expect(unchanged.affected).toEqual(new Set());
  });

  it('notes itself as affected by a pending update that changes data replaced before anything read it', () => {
    const replaceWith: [string, (e: ReturnType<typeof createEntry<string[]>>) => void][] = [
      ['a write', ({ entry }) => entry.write([])],
      ['an update', ({ update }) => update(() => [])],
      ['a landing fetch', ({ landFetch }) => landFetch([])],
    ];
    for (const [name, replace] of replaceWith) {
      const created = createEntry<string[]>();
      const { entry, addPending } = created;
      const removal = addPending((data) => data.filter((item) => item !== 'a'));
      entry.write(['a']);

      replace(created);

      expect(entry.serverData(), name).toEqual([]);
      expect(removal.affected, name).toEqual(new Set([entry]));
    }
  });

  it('keeps the reference a pending update made while another one that changes nothing comes and goes', () => {
    const { entry, addPending, removePending } = createEntry<{ id: string }[]>();
    entry.write([{ id: '1' }]);
    addPending((data) => data.map(({ id }) => ({ id: `${id}!` })));
    const shown = entry.data();

    const unchanged = addPending((data) => data.map((item) => item));
    expect(entry.data()).toBe(shown);
    removePending(unchanged);
    entry.confirm(unchanged);

    expect(entry.data()).toBe(shown);
  });

  it('skips a pending update that throws and reports it once, however often the data is read', () => {
    const { entry, errors, addPending } = createEntry<string[]>();
    const bug = new Error('unexpected data');
    entry.write(['server']);
    const broken = addPending(() => {
      throw bug;
    });
    addPending((data) => [...data, 'second']);

    expect([entry.data(), entry.data()]).toEqual([
      ['server', 'second'],
      ['server', 'second'],
    ]);
    expect(errors).toEqual([bug]);
    expect(broken.affected).toEqual(new Set());
  });

  it('runs pending updates outside the reactive context that reads the data', () => {
    const { entry, addPending } = createEntry<string>();
    const suffix = signal('one');
    const runs = signal(0);
    entry.write('server');
    addPending((data) => {
      runs.update((n) => n + 1);
      return `${data} ${suffix()}`;
    });
    const view = computed(() => entry.data());
    expect(view()).toBe('server one');

    suffix.set('two');

    expect(view()).toBe('server one');
    expect(runs()).toBe(1);
  });

  it('confirms an update into the server data, and applies it again to the result of a running fetch', () => {
    const { entry, addPending, removePending, startFetch, landFetch } = createEntry<string[]>();
    entry.write(['server']);
    const update = addPending((data) => [...data, 'confirmed']);
    startFetch();

    removePending(update);
    entry.confirm(update);

    expect(entry.serverData()).toEqual(['server', 'confirmed']);
    landFetch(['fetched']);
    expect(entry.serverData()).toEqual(['fetched', 'confirmed']);
    startFetch();
    landFetch(['next']);
    expect(entry.serverData()).toEqual(['next']);
  });

  it('asks for a Trailing Refetch only when a confirmed update changes the landing result', () => {
    const add = (data: string[]) => (data.includes('new') ? data : [...data, 'new']);
    for (const [fetched, refetches] of [
      [['new'], false],
      [['old'], true],
    ] as const) {
      const { entry, addPending, startFetch, landFetch } = createEntry<string[]>();
      startFetch();
      entry.confirm(addPending(add));
      landFetch([...fetched]);
      expect(entry.pendingRefetch).toBe(refetches);
    }
  });

  it('skips a confirmed update that throws on the current data, reports it, and still runs it on the landing result', () => {
    const { entry, errors, addPending, removePending, startFetch, landFetch } =
      createEntry<string>();
    const bug = new Error('unexpected data');
    const update = addPending((data) => {
      if (data === 'odd') throw bug;
      return `${data} confirmed`;
    });
    removePending(update);
    entry.write('odd');
    startFetch();

    entry.confirm(update);

    expect(entry.serverData()).toBe('odd');
    expect(errors).toEqual([bug]);
    landFetch('fetched');
    expect(entry.serverData()).toBe('fetched confirmed');
  });

  it('runs an update by query definition with the entry args, and one by Typed Tag with the data alone', () => {
    const { entry } = createEntry<string>('args');
    entry.write('data');
    const tag = defineTag<string>('tag');

    for (const [updateTarget, args] of [
      [target, 'args'],
      [tag(), undefined],
    ] as const) {
      const fn = vi.fn((data: string, _args: unknown) => data);
      entry.prepareUpdate(toCacheUpdate(updateTarget, fn));
      expect(fn).toHaveBeenCalledExactlyOnceWith('data', args);
    }
  });
});

/** An entry of a paginated query with numbered pages, two items each, answering from `results`. */
function createPagedEntry(results: Record<number, string[]>, itemId?: (item: unknown) => unknown) {
  const asked: unknown[] = [];
  const entry = new CacheEntry<string[]>(
    undefined,
    async (ctx) => {
      const page = 'page' in ctx ? ctx.page : undefined;
      asked.push(page);
      return results[Number(page)];
    },
    [],
    undefined,
    () => undefined,
    signal([]),
    () => undefined,
    {
      firstPage: 1,
      // Safe, both casts: `results` holds string arrays, and its Pages are numbers.
      items: (result) => result as string[],
      nextPage: (result, page) =>
        (result as string[]).length < 2 ? undefined : (page as number) + 1,
      itemId,
    },
  );
  /** Loads the next page or refreshes, as the engine does, with `during` run before the result lands. */
  const load = async (more: boolean, during?: () => void) => {
    entry.isFetching.set(true);
    entry.loadsNextPage = more;
    const data = await entry.load(new AbortController().signal);
    during?.();
    // Safe: it lists the items of `results`, which are strings.
    entry.land(data as string[]);
    entry.isFetching.set(false);
  };
  const update = (fn: (data: string[]) => string[]) =>
    entry.prepareUpdate(toCacheUpdate(target, fn))();
  return { entry, asked, load, update };
}

describe('CacheEntry of a paginated query', () => {
  it('starts from the first Page and adds each next one, following nextPage until it ends the list', async () => {
    const { entry, asked, load } = createPagedEntry({ 1: ['a', 'b'], 2: ['c'] });
    expect(entry.hasMore()).toBe(false);

    await load(false);
    expect(entry.serverData()).toEqual(['a', 'b']);
    expect(entry.hasMore()).toBe(true);

    await load(true);
    expect(entry.serverData()).toEqual(['a', 'b', 'c']);
    expect(entry.paging()).toEqual({ pageCount: 2, nextPage: undefined, lastResult: ['c'] });
    expect(entry.hasMore()).toBe(false);
    expect(asked).toEqual([1, 2]);
  });

  it('drops an item whose id is already in the list or earlier in its page, keeping the first', async () => {
    const byFirstLetter = (item: unknown) => String(item)[0];
    const { entry, load } = createPagedEntry(
      { 1: ['a1', 'b1'], 2: ['b2', 'c1', 'c2'] },
      byFirstLetter,
    );

    await load(false);
    await load(true);

    expect(entry.serverData()).toEqual(['a1', 'b1', 'c1']);
  });

  it('applies an update made while a next page loads once to the whole list', async () => {
    const { entry, load, update } = createPagedEntry({ 1: ['a', 'b'], 2: ['c', 'd'] });
    await load(false);

    await load(true, () => update((data) => data.map((item) => `${item}!`)));

    expect(entry.serverData()).toEqual(['a!', 'b!', 'c!', 'd!']);
  });

  it('refreshes as many pages as the list has, in order, and changes nothing before it lands', async () => {
    const results: Record<number, string[]> = { 1: ['a', 'b'], 2: ['c', 'd'], 3: ['e', 'f'] };
    const { entry, asked, load } = createPagedEntry(results);
    await load(false);
    await load(true);
    const before = entry.paging();
    results[1] = ['new', 'a'];
    results[2] = ['b', 'c'];

    await load(false, () => {
      expect(entry.serverData()).toEqual(['a', 'b', 'c', 'd']);
      expect(entry.paging()).toBe(before);
    });

    expect(entry.serverData()).toEqual(['new', 'a', 'b', 'c']);
    expect(entry.paging()).toEqual({ pageCount: 2, nextPage: 3, lastResult: ['b', 'c'] });
    expect(asked).toEqual([1, 2, 1, 2]);
  });

  it('ends a refresh where the list now ends, and has fewer pages from then on', async () => {
    const results: Record<number, string[]> = { 1: ['a', 'b'], 2: ['c', 'd'] };
    const { entry, asked, load } = createPagedEntry(results);
    await load(false);
    await load(true);
    results[1] = ['a'];

    await load(false);

    expect(entry.serverData()).toEqual(['a']);
    expect(entry.paging()).toEqual({ pageCount: 1, nextPage: undefined, lastResult: ['a'] });
    expect(asked).toEqual([1, 2, 1]);
  });

  it('asks for no further page of a refresh once it is evicted', async () => {
    const { entry, asked, load } = createPagedEntry({ 1: ['a', 'b'], 2: ['c', 'd'] });
    await load(false);
    await load(true);

    const refresh = load(false);
    entry.evicted.set(true);
    await refresh;

    expect(asked).toEqual([1, 2, 1]);
  });

  it('drops an item that a refresh brings on two pages, keeping the first', async () => {
    const results: Record<number, string[]> = { 1: ['a1', 'b1'], 2: ['c1', 'd1'] };
    const { entry, load } = createPagedEntry(results, (item) => String(item)[0]);
    await load(false);
    await load(true);
    results[2] = ['b2', 'c2'];

    await load(false);

    expect(entry.serverData()).toEqual(['a1', 'b1', 'c2']);
  });

  it('applies an update made during a refresh once to the refreshed list', async () => {
    const { entry, load, update } = createPagedEntry({ 1: ['a', 'b'], 2: ['c', 'd'] });
    await load(false);
    await load(true);

    await load(false, () => update((data) => ['new', ...data]));

    expect(entry.serverData()).toEqual(['new', 'a', 'b', 'c', 'd']);
  });

  it("keeps a next page's failure apart from a refresh's, until a refresh succeeds", async () => {
    const { entry, load } = createPagedEntry({ 1: ['a', 'b'] });
    await load(false);
    entry.loadsNextPage = true;
    entry.fail('page failed');
    expect([entry.loadMoreError(), entry.error(), entry.status()]).toEqual([
      'page failed',
      undefined,
      'success',
    ]);

    entry.loadsNextPage = false;
    entry.fail('refresh failed');
    expect([entry.loadMoreError(), entry.error(), entry.status()]).toEqual([
      'page failed',
      'refresh failed',
      'error',
    ]);

    await load(false);
    expect([entry.loadMoreError(), entry.error(), entry.status()]).toEqual([
      undefined,
      undefined,
      'success',
    ]);
  });

  it('keeps where the list stands when an update changes its items', async () => {
    const { entry, load, update } = createPagedEntry({ 1: ['a', 'b'] });
    await load(false);
    const before = entry.paging();

    update(() => []);

    expect(entry.paging()).toBe(before);
    expect(entry.hasMore()).toBe(true);
  });
});
