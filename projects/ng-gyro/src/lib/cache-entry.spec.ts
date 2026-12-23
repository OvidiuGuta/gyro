import { CacheEntry } from './cache-entry';

/** An entry whose fetches the test starts and lands by hand, as the engine would. */
function createEntry<TData>() {
  const entry = new CacheEntry<TData>(
    () => Promise.reject(new Error("run is the engine's to call")),
    [],
    undefined,
    () => undefined,
  );
  const startFetch = () => entry.isFetching.set(true);
  const landFetch = (data: TData) => {
    entry.land(data);
    entry.isFetching.set(false);
  };
  const failFetch = (error: unknown) => {
    entry.fail(error);
    entry.isFetching.set(false);
  };
  return { entry, startFetch, landFetch, failFetch };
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

  it("applies several writes made during a fetch to its result in the order they were made, keeping the fetch's other changes", () => {
    const { entry, startFetch, landFetch } = createEntry<string[]>();
    startFetch();
    entry.write(['first'], (data) => [...data, 'first']);
    entry.write(['first', 'second'], (data) => [...data, 'second']);

    landFetch(['fetched']);

    expect(entry.serverData()).toEqual(['fetched', 'first', 'second']);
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
