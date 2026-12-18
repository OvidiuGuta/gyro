import { Component, type Signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { injectQuery } from './inject-query';
import { defineQuery, type QueryDefinition, type QueryRef, type QueryStatus } from './query';

interface Task {
  id: string;
  title: string;
}

const seed: Task[] = [{ id: '1', title: 'Write the sync ADR' }];

/** A promise the test settles by hand, to observe the ref while a fetch runs. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => (resolve = res));
  return { promise, resolve };
}

/** Builds a zero-arg query whose handler the test controls, counting its calls. */
function controlledQuery() {
  const response = deferred<Task[]>();
  const handler = vi.fn(() => response.promise);
  return { list: defineQuery({ handler }), handler, response };
}

/** Mounts a host component reading `list`, returning the ref it holds. */
function mount(list: QueryDefinition<void, Task[]>) {
  @Component({ selector: 'lib-host', template: '' })
  class Host {
    readonly tasks = injectQuery(list);
  }
  const fixture = TestBed.createComponent(Host);
  return { fixture, ref: fixture.componentInstance.tasks };
}

function snapshot(ref: QueryRef<Task[]>) {
  return {
    status: ref.status(),
    data: ref.data(),
    isLoading: ref.isLoading(),
    isFetching: ref.isFetching(),
  };
}

describe('defineQuery', () => {
  it('infers a zero-arg query and its data from the handler, with no generics', () => {
    const list = defineQuery({ handler: async () => seed });

    expectTypeOf(list).toEqualTypeOf<QueryDefinition<void, Task[]>>();
  });
});

describe('injectQuery', () => {
  it('is pending, loading and fetching during the first fetch, then succeeds', async () => {
    const { list, response } = controlledQuery();
    const { ref } = mount(list);

    expect(snapshot(ref)).toEqual({
      status: 'pending',
      data: undefined,
      isLoading: true,
      isFetching: true,
    });

    response.resolve(seed);
    await vi.waitFor(() =>
      expect(snapshot(ref)).toEqual({
        status: 'success',
        data: seed,
        isLoading: false,
        isFetching: false,
      }),
    );
  });

  it('calls the handler with no args and a context carrying an AbortSignal', () => {
    const { list, handler } = controlledQuery();
    mount(list);

    expect(handler).toHaveBeenCalledWith(undefined, { signal: expect.any(AbortSignal) });
  });

  it('shares one request between two components subscribing at once', async () => {
    const { list, handler, response } = controlledQuery();
    const first = mount(list);
    const second = mount(list);

    response.resolve(seed);
    await vi.waitFor(() => expect(second.ref.data()).toEqual(seed));
    expect(first.ref.data()).toEqual(seed);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('fetches nothing when a component remounts on a cached entry', async () => {
    const { list, handler, response } = controlledQuery();
    const first = mount(list);
    response.resolve(seed);
    await vi.waitFor(() => expect(first.ref.status()).toBe('success'));
    first.fixture.destroy();

    const { ref } = mount(list);

    expect(snapshot(ref)).toEqual({
      status: 'success',
      data: seed,
      isLoading: false,
      isFetching: false,
    });
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('reports a rejected handler as the error status', async () => {
    const failure = new Error('backend down');
    const list = defineQuery({ handler: async (): Promise<Task[]> => Promise.reject(failure) });
    const { ref } = mount(list);

    await vi.waitFor(() => expect(ref.status()).toBe('error'));
    expect(ref.error()).toBe(failure);
    expect(ref.isFetching()).toBe(false);
  });

  it('works with no provider set up, taking no args for a zero-arg query', () => {
    const list = defineQuery({ handler: async () => seed });
    let ref: QueryRef<Task[]> | undefined;

    // A bare TestBed: no provideGyro, no other provider.
    TestBed.runInInjectionContext(() => (ref = injectQuery(list)));

    expect(ref?.status()).toBe('pending');
    expectTypeOf(injectQuery<Task[]>).parameters.toEqualTypeOf<[QueryDefinition<void, Task[]>]>();
  });

  it('exposes read-only signals typed from the definition', () => {
    const { list } = controlledQuery();
    const { ref } = mount(list);

    expectTypeOf(ref.data).toEqualTypeOf<Signal<Task[] | undefined>>();
    expectTypeOf(ref.error).toEqualTypeOf<Signal<unknown>>();
    expectTypeOf(ref.status).toEqualTypeOf<Signal<QueryStatus>>();
    expectTypeOf(ref.isLoading).toEqualTypeOf<Signal<boolean>>();
    expectTypeOf(ref.isFetching).toEqualTypeOf<Signal<boolean>>();
    expect(ref.status).not.toHaveProperty('set');
  });
});
