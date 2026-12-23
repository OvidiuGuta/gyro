import { TestBed } from '@angular/core/testing';
import { provideGyro } from './config';
import { SKIP } from './inject-query';
import { getGyro, mountWithArgs, queuedQueryByArgs, settled } from './spec-helpers';

/** Mounts a query by page number, keeping previous data, whose first page has loaded `['one']`. */
async function mountFirstPage() {
  const { query, handler, calls } = queuedQueryByArgs<number, string[]>();
  const mounted = mountWithArgs(query, 1, { keepPreviousData: true });
  calls[0].resolve(['one']);
  await settled();
  const snapshot = () => ({
    data: mounted.ref.data(),
    error: mounted.ref.error(),
    status: mounted.ref.status(),
    isFetching: mounted.ref.isFetching(),
    isLoading: mounted.ref.isLoading(),
  });
  return { ...mounted, query, handler, calls, snapshot };
}

const showing = (data: string[] | undefined) => ({
  data,
  error: undefined,
  status: 'success',
  isFetching: false,
  isLoading: false,
});
const pendingOver = (data: string[] | undefined) => ({
  data,
  error: undefined,
  status: 'pending',
  isFetching: true,
  isLoading: data === undefined,
});

describe('injectQuery with keepPreviousData', () => {
  it('keeps the data as pending and fetching, but not loading, until the new args load', async () => {
    const { calls, setArgs, snapshot } = await mountFirstPage();
    expect(snapshot()).toEqual(showing(['one']));

    setArgs(2);
    expect(snapshot()).toEqual(pendingOver(['one']));

    calls[1].resolve(['two']);
    await settled();
    expect(snapshot()).toEqual(showing(['two']));
  });

  it('starts empty and loading, as there is nothing to keep', () => {
    const { query } = queuedQueryByArgs<number, string[]>();
    const { ref } = mountWithArgs(query, 1, { keepPreviousData: true });

    expect(ref.data()).toBeUndefined();
    expect(ref.isLoading()).toBe(true);
  });

  it('keeps the last loaded data through several args changes, until the final args load', async () => {
    const { calls, setArgs, snapshot } = await mountFirstPage();

    setArgs(2);
    setArgs(3);
    setArgs(4);
    expect(snapshot()).toEqual(pendingOver(['one']));
    // A late answer for args already left is not what the final args show.
    calls[1].resolve(['two']);
    await settled();
    expect(snapshot()).toEqual(pendingOver(['one']));

    calls[3].resolve(['four']);
    await settled();
    expect(snapshot()).toEqual(showing(['four']));
  });

  it('keeps data that landed right before the args changed, with no render in between', async () => {
    const { calls, args, fixture, setArgs, snapshot } = await mountFirstPage();
    setArgs(2);
    calls[1].resolve(['two']);
    // Microtasks only: the fetch settles, and Angular has not rendered yet.
    for (let turn = 0; turn < 10; turn++) await Promise.resolve();

    args.set(3);
    fixture.detectChanges();

    expect(snapshot()).toEqual(pendingOver(['two']));
  });

  it('shows args already cached at once, and keeps their data for the next args', async () => {
    const { handler, calls, setArgs, snapshot } = await mountFirstPage();
    setArgs(2);
    calls[1].resolve(['two']);
    await settled();

    setArgs(1);
    expect(snapshot()).toEqual(showing(['one']));
    expect(handler).toHaveBeenCalledTimes(2);

    setArgs(3);
    expect(snapshot()).toEqual(pendingOver(['one']));
  });

  it('stays successful during a background refresh of the args on screen', async () => {
    const { ref, snapshot } = await mountFirstPage();

    ref.invalidate();

    expect(snapshot()).toEqual({ ...showing(['one']), isFetching: true });
  });

  it('shows no data once the new args fail, and the last loaded data again for the args after them', async () => {
    const { calls, setArgs, snapshot } = await mountFirstPage();
    const failure = new Error('Server error');
    setArgs(2);

    calls[1].reject(failure);
    await settled();
    expect(snapshot()).toEqual({ ...showing(undefined), error: failure, status: 'error' });

    setArgs(3);
    expect(snapshot()).toEqual(pendingOver(['one']));
  });

  it("shows a Cache Update to the previous args' entry in the data still on screen", async () => {
    const { query, setArgs, snapshot } = await mountFirstPage();
    setArgs(2);

    getGyro().update(query, (items, page) => items.map((item) => `${item}, edited on ${page}`));

    expect(snapshot()).toEqual(pendingOver(['one, edited on 1']));
  });

  it('keeps the previous data even when the cache keeps no idle entries', async () => {
    TestBed.configureTestingModule({ providers: [provideGyro({ maxIdleEntries: 0 })] });
    const { setArgs, snapshot } = await mountFirstPage();

    setArgs(2);

    expect(snapshot()).toEqual(pendingOver(['one']));
  });

  it('drops the previous data on SKIP', async () => {
    const { setArgs, snapshot } = await mountFirstPage();

    setArgs(SKIP);
    expect(snapshot()).toEqual({ ...showing(undefined), status: 'idle' });

    setArgs(2);
    expect(snapshot()).toEqual(pendingOver(undefined));
  });

  it.each(['after a render', 'at once'])(
    'drops the previous data on reset(), whether the ref re-attaches %s',
    async (when) => {
      const { fixture, ref, setArgs, snapshot } = await mountFirstPage();
      const reset = () => {
        getGyro().reset();
        if (when === 'after a render') {
          fixture.detectChanges();
          expect(snapshot()).toEqual({ ...showing(undefined), status: 'idle' });
        }
      };

      reset();
      setArgs(2);
      expect(snapshot()).toEqual(pendingOver(undefined));

      reset();
      ref.invalidate();
      expect(snapshot()).toEqual(pendingOver(undefined));
    },
  );

  it('drops previous data still on screen on reset(), even once its entry was evicted', async () => {
    TestBed.configureTestingModule({ providers: [provideGyro({ maxIdleEntries: 0 })] });
    const { setArgs, snapshot } = await mountFirstPage();
    setArgs(2);

    getGyro().reset();
    setArgs(3);

    expect(snapshot()).toEqual(pendingOver(undefined));
  });
});
