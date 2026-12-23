import { CacheEntry } from './cache-entry';

/** An entry whose fetches the test starts and lands by hand, as the engine would. */
function createEntry<TData>() {
  const entry = new CacheEntry<TData>(
    undefined,
    () => Promise.reject(new Error("run is the engine's to call")),
    [],
    undefined,
    () => undefined,
  );
  const startFetch = () => entry.isFetching.set(true);
  const landFetch = (data: TData) => {
    const errors = entry.land(data);
    entry.isFetching.set(false);
    return errors;
  };
  const update = (fn: (data: TData) => TData) => entry.prepareUpdate(fn)();
  const failFetch = (error: unknown) => {
    entry.fail(error);
    entry.isFetching.set(false);
  };
  return { entry, startFetch, landFetch, failFetch, update };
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

    expect(landFetch(['fetched'])).toEqual([]);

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

    const commit = entry.prepareUpdate((data) => `${data} updated`);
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
    expect(seen).toHaveBeenCalledExactlyOnceWith(null);
    expect(entry.serverData()).toBe('null updated');
  });

  it('forgets an update made with no data and no running fetch', () => {
    const { entry, startFetch, landFetch, update } = createEntry<string>();
    update((data) => `${data} updated`);

    startFetch();
    landFetch('fetched');

    expect(entry.serverData()).toBe('fetched');
  });

  it('skips an update that throws on the landing data, applies the others, and returns its error', () => {
    const { entry, startFetch, landFetch, update } = createEntry<string[]>();
    const bug = new Error('unexpected data');
    startFetch();
    update((data) => [...data, 'first']);
    update(() => {
      throw bug;
    });
    update((data) => [...data, 'third']);

    expect(landFetch(['fetched'])).toEqual([bug]);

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
});
