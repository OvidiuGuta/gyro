import {
  Component,
  type EnvironmentProviders,
  inject,
  Injectable,
  input,
  PLATFORM_ID,
  signal,
  type Signal,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { type } from 'arktype';
import { provideGyro } from './config';
import { injectGyro } from './inject-gyro';
import { injectQuery, SKIP } from './inject-query';
import {
  defineQuery,
  type QueryDefinition,
  type QueryOptions,
  type QueryRef,
  type QueryStatus,
} from './query';
import { SchemaValidationError } from './schema-validation';
import { controlledSubscribable, syncSubscribable } from './spec-helpers';
import type { StandardSchemaV1 } from './standard-schema';
import { defineTag, invalidationOnly, type Tag, type TypedTag } from './tag';

interface Task {
  id: string;
  title: string;
}

const seed: Task[] = [
  { id: '1', title: 'Write the sync ADR' },
  { id: '2', title: 'Set up the workspace' },
];

/** A promise the test settles by hand, to observe the ref while a fetch runs. */
function deferred<T>() {
  // Safe: the Promise executor runs synchronously, so `resolve` is assigned before it is returned.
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
  fixture.detectChanges();
  return { fixture, ref: fixture.componentInstance.tasks };
}

/** Builds a query by args whose handler the test settles per call, counting its calls. */
function controlledQueryByArgs<TArgs>() {
  const calls: { args: TArgs; resolve: (task: Task) => void }[] = [];
  const handler = vi.fn((args: TArgs) => {
    const response = deferred<Task>();
    calls.push({ args, resolve: response.resolve });
    return response.promise;
  });
  return { query: defineQuery({ handler }), handler, calls };
}

/** Mounts a host component reading `def` with args from a signal the test sets. */
function mountWithArgs<TArgs, TData>(
  def: QueryDefinition<TArgs, TData>,
  initial: NoInfer<TArgs> | typeof SKIP,
) {
  const args = signal<TArgs | typeof SKIP>(initial);
  @Component({ selector: 'lib-args-host', template: '' })
  class Host {
    readonly query = injectQuery(def, args);
  }
  const fixture = TestBed.createComponent(Host);
  fixture.detectChanges();
  const setArgs = (next: NoInfer<TArgs> | typeof SKIP) => {
    args.set(next);
    fixture.detectChanges();
  };
  return { fixture, ref: fixture.componentInstance.query, setArgs, args };
}

function snapshot<TData>(ref: QueryRef<TData>) {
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

  it('infers args from the handler and types a tags resolver against them', () => {
    const byIdTag = defineTag((id: string) => `task:${id}`);
    const byId = defineQuery({
      // A destructured, untyped context, as real handlers write it.
      handler: async (id: string, { signal }) => (signal.aborted ? undefined : seed[0]),
      tags: (id) => [byIdTag(id)],
    });

    expectTypeOf(byId).toEqualTypeOf<QueryDefinition<string, Task | undefined>>();
    defineQuery({
      handler: async (id: string) => id,
      // @ts-expect-error the resolver's args must match the handler's
      tags: (id: number) => [byIdTag(String(id))],
    });
  });
});

describe('defineQuery with Typed Tags', () => {
  interface Joined {
    task: Task;
    assignee: string;
  }
  interface DetailedTask extends Task {
    notes: string;
  }
  const plain = defineTag('plain');
  const all = defineTag<Task[]>('tasks');
  const byId = defineTag<Task, [id: string]>((id) => `task:${id}`);
  const getAll = async () => seed;
  const getTask = async (id: string): Promise<Task> => ({ id, title: '' });
  const getJoined = async (id: string): Promise<Joined> => ({
    task: { id, title: '' },
    assignee: '',
  });
  const getDetailed = async (id: string): Promise<DetailedTask> => ({ id, title: '', notes: '' });
  /** A task schema whose output type differs from its input. */
  const DatedTask = type({ id: 'string', due: 'string.date.iso.parse' });

  it('accepts a Typed Tag of the data the query caches, and infers the query as before', () => {
    const list = defineQuery({ tags: [plain(), all()], handler: getAll });
    const detail = defineQuery({ handler: getTask, tags: (id) => [plain(), byId(id)] });
    const listFactory = defineQuery(() => ({ tags: [plain(), all()], handler: getAll }));
    const detailFactory = defineQuery(() => ({
      handler: getTask,
      tags: (id) => [plain(), byId(id)],
    }));

    expectTypeOf(list).toEqualTypeOf<QueryDefinition<void, Task[]>>();
    expectTypeOf(detail).toEqualTypeOf<QueryDefinition<string, Task>>();
    expectTypeOf(listFactory).toEqualTypeOf<QueryDefinition<void, Task[]>>();
    expectTypeOf(detailFactory).toEqualTypeOf<QueryDefinition<string, Task>>();
  });

  it('rejects a Typed Tag on a query caching another shape', () => {
    // @ts-expect-error static tags: a joined query is not a Task
    defineQuery({ handler: getJoined, tags: [byId('1')] });
    // @ts-expect-error resolver: a joined query is not a Task
    defineQuery({ handler: getJoined, tags: (id) => [byId(id)] });
    // @ts-expect-error Setup Factory, static tags: a joined query is not a Task
    defineQuery(() => ({ handler: getJoined, tags: [byId('1')] }));
    // @ts-expect-error Setup Factory, resolver: a joined query is not a Task
    defineQuery(() => ({ handler: getJoined, tags: (id) => [byId(id)] }));
    // @ts-expect-error a list is not a Task
    defineQuery({ handler: getAll, tags: [byId('1')] });
  });

  it('rejects a Typed Tag on a query caching a wider or narrower shape', () => {
    const maybeTask = async (id: string): Promise<Task | undefined> => ({ id, title: '' });
    const detailed = defineTag<DetailedTask, [id: string]>((id) => `task:${id}`);

    // @ts-expect-error static tags: the query caches a field a Task lacks
    defineQuery({ handler: getDetailed, tags: [byId('1')] });
    // @ts-expect-error resolver: the query caches a field a Task lacks
    defineQuery({ handler: getDetailed, tags: (id) => [byId(id)] });
    // @ts-expect-error Setup Factory, static tags: the query caches a field a Task lacks
    defineQuery(() => ({ handler: getDetailed, tags: [byId('1')] }));
    // @ts-expect-error Setup Factory, resolver: the query caches a field a Task lacks
    defineQuery(() => ({ handler: getDetailed, tags: (id) => [byId(id)] }));
    // @ts-expect-error the query may cache undefined
    defineQuery({ handler: maybeTask, tags: (id) => [byId(id)] });
    // @ts-expect-error the tag declares a field the query lacks
    defineQuery({ handler: getTask, tags: (id) => [detailed(id)] });
  });

  it('rejects a Typed Tag on a query caching an optional field more or less, at any depth', () => {
    interface NotedTask extends Task {
      notes?: string;
    }
    const noted = defineTag<NotedTask, [id: string]>((id) => `task:${id}`);
    const joined = defineTag<Joined>('joined');
    const getNoted = async (id: string): Promise<NotedTask> => ({ id, title: '' });
    const getAllNoted = async (): Promise<NotedTask[]> => [];
    const getJoinedNoted = async (): Promise<{ task: NotedTask; assignee: string }> => ({
      task: seed[0],
      assignee: '',
    });
    const schema = type({ id: 'string', title: 'string', 'notes?': 'string' });

    // @ts-expect-error static tags: a Task has no notes
    defineQuery({ handler: getNoted, tags: [byId('1')] });
    // @ts-expect-error resolver: a Task has no notes
    defineQuery({ handler: getNoted, tags: (id) => [byId(id)] });
    // @ts-expect-error Setup Factory, static tags: a Task has no notes
    defineQuery(() => ({ handler: getNoted, tags: [byId('1')] }));
    // @ts-expect-error Setup Factory, resolver: a Task has no notes
    defineQuery(() => ({ handler: getNoted, tags: (id) => [byId(id)] }));
    // @ts-expect-error in a list
    defineQuery({ handler: getAllNoted, tags: [all()] });
    // @ts-expect-error in a nested object
    defineQuery({ handler: getJoinedNoted, tags: [joined()] });
    // @ts-expect-error in a schema's output
    defineQuery({ handler: getTask, tags: (id) => [byId(id)], schema });
    // @ts-expect-error the tag declares an optional field the query lacks
    defineQuery({ handler: getTask, tags: (id) => [noted(id)] });

    defineQuery({ handler: getNoted, tags: (id) => [noted(id)] });
  });

  it('accepts a Typed Tag of the same type written another way', () => {
    type Json = string | number | boolean | null | Json[] | { [key: string]: Json };
    interface Everything {
      id: string;
      parent?: Everything;
      children: readonly Everything[];
      state: { kind: 'open'; due?: Date } | { kind: 'done'; by: string | undefined };
      pair: [first: string, second?: number];
      labels: Map<string, Set<string>>;
      extra: Record<string, unknown>;
      payload: Json;
      format(value: Date): string;
    }
    const get =
      <TData>() =>
      async (): Promise<TData> =>
        Promise.reject(new Error('never called'));

    // Interface, literal type, intersection and `readonly` fields.
    defineQuery({ handler: get<{ id: string; title: string }>(), tags: [byId('1')] });
    defineQuery({ handler: get<{ id: string } & { title: string }>(), tags: () => [byId('1')] });
    defineQuery({ handler: get<Readonly<Task>>(), tags: [byId('1')] });
    defineQuery(() => ({ handler: get<Pick<Task, 'id' | 'title'>[]>(), tags: () => [all()] }));
    // Schema output.
    const schema = type({ id: 'string', title: 'string' });
    defineQuery({ handler: getAll, tags: [all()], schema: schema.array() });
    // Fields of every kind, and data that is not an object.
    defineQuery({ handler: get<Everything>(), tags: [defineTag<Everything>('all')()] });
    defineQuery({
      handler: get<Omit<Everything, 'id'> & { id: string }>(),
      tags: () => [defineTag<Everything>('all')()],
    });
    defineQuery({ handler: get<Json>(), tags: [defineTag<Json>('json')()] });
    defineQuery({ handler: get<unknown>(), tags: [defineTag<unknown>('unknown')()] });
    defineQuery({ handler: get<number | null>(), tags: [defineTag<number | null>('count')()] });
    // Data named by a type parameter.
    const generic = <TData extends object>(tag: TypedTag<TData[]>) =>
      defineQuery({ handler: get<TData[]>(), tags: () => [tag] });
    expectTypeOf(generic(all())).toEqualTypeOf<QueryDefinition<void, Task[]>>();
  });

  it('rejects the mismatch when a plain or an invalidation-only tag sits beside it', () => {
    // @ts-expect-error static tags
    defineQuery({ handler: getJoined, tags: [plain(), byId('1')] });
    // @ts-expect-error resolver
    defineQuery({ handler: getJoined, tags: (id) => [invalidationOnly(all()), byId(id)] });
    // @ts-expect-error Setup Factory, static tags
    defineQuery(() => ({ handler: getJoined, tags: [byId('1'), plain()] }));
    // @ts-expect-error Setup Factory, resolver
    defineQuery(() => ({ handler: getJoined, tags: (id) => [plain(), byId(id)] }));
  });

  it("checks the tag against a schema's output, not the handler's result", () => {
    const parsed = defineTag<{ id: string; due: Date }>('parsed');
    const unparsed = defineTag<{ id: string; due: string }>('unparsed');
    const handler = async () => ({ id: '1', due: '2026-12-23' });

    const dated = defineQuery({ handler, tags: [parsed()], schema: DatedTask });
    expectTypeOf(dated).toEqualTypeOf<QueryDefinition<void, { id: string; due: Date }>>();
    defineQuery({ handler, tags: () => [parsed()], schema: DatedTask });
    defineQuery(() => ({ handler, tags: () => [parsed()], schema: DatedTask }));

    // @ts-expect-error static tags: the schema turns `due` into a Date
    defineQuery({ handler, tags: [unparsed()], schema: DatedTask });
    // @ts-expect-error resolver: the schema turns `due` into a Date
    defineQuery({ handler, tags: () => [unparsed()], schema: DatedTask });
    // @ts-expect-error Setup Factory: the schema turns `due` into a Date
    defineQuery(() => ({ handler, tags: () => [unparsed()], schema: DatedTask }));
  });

  it('accepts a Typed Tag marked invalidation only on a query of any shape', () => {
    const joined = defineQuery({ handler: getJoined, tags: [invalidationOnly(byId('1'))] });
    const byArgs = defineQuery({ handler: getJoined, tags: (id) => [invalidationOnly(byId(id))] });
    const factory = defineQuery(() => ({
      handler: getJoined,
      tags: (id) => [plain(), invalidationOnly(byId(id))],
    }));

    expectTypeOf(joined).toEqualTypeOf<QueryDefinition<string, Joined>>();
    expectTypeOf(byArgs).toEqualTypeOf<QueryDefinition<string, Joined>>();
    expectTypeOf(factory).toEqualTypeOf<QueryDefinition<string, Joined>>();
  });
});

/** A root service a Setup Factory injects, holding the tasks it serves. */
@Injectable({ providedIn: 'root' })
class TaskSource {
  readonly tasks = seed;
}

describe('defineQuery with a Setup Factory', () => {
  /** Builds a query by id whose factory injects `TaskSource`, counting its runs. */
  function injectingQuery() {
    const setup = vi.fn();
    // Written inline, as apps write it: a factory wrapped in `vi.fn` would lose its contextual type.
    const byId = defineQuery(() => {
      setup();
      const source = inject(TaskSource);
      return {
        handler: async (id: string, { signal }) =>
          signal.aborted ? undefined : source.tasks.find((task) => task.id === id),
        tags: (id) => [defineTag((tagId: string) => `task:${tagId}`)(id)],
      };
    });
    return { byId, setup };
  }

  it('lets the factory inject a service, inferring args and data from the returned config', async () => {
    const { byId } = injectingQuery();
    const zeroArg = defineQuery(() => ({ handler: async () => inject(TaskSource).tasks }));

    expectTypeOf(byId).toEqualTypeOf<QueryDefinition<string, Task | undefined>>();
    expectTypeOf(zeroArg).toEqualTypeOf<QueryDefinition<void, Task[]>>();
    const { ref } = mountWithArgs(byId, '2');
    await vi.waitFor(() => expect(ref.data()).toEqual(seed[1]));
  });

  it('runs the factory once, on first use, however many components use the query', async () => {
    const { byId, setup } = injectingQuery();
    const first = mountWithArgs(byId, '1');
    mountWithArgs(byId, '1');
    first.setArgs('2');
    await vi.waitFor(() => expect(first.ref.data()).toEqual(seed[1]));

    expect(setup).toHaveBeenCalledTimes(1);
  });

  it('runs the factory once per root injector, each holding its own cache', async () => {
    const { byId, setup } = injectingQuery();
    const first = mountWithArgs(byId, '1');
    await vi.waitFor(() => expect(first.ref.data()).toEqual(seed[0]));

    // A fresh TestBed: a new root injector.
    TestBed.resetTestingModule();
    const { ref } = mountWithArgs(byId, '1');

    expect(snapshot(ref)).toEqual({
      status: 'pending',
      data: undefined,
      isLoading: true,
      isFetching: true,
    });
    await vi.waitFor(() => expect(ref.data()).toEqual(seed[0]));
    expect(setup).toHaveBeenCalledTimes(2);
  });

  it('never runs the factory of a definition no component uses, nor of one held back by SKIP', () => {
    const { setup } = injectingQuery();
    const skipped = injectingQuery();

    mountWithArgs(skipped.byId, SKIP);

    expect(setup).not.toHaveBeenCalled();
    expect(skipped.setup).not.toHaveBeenCalled();
  });
});

/** A task as the backend sends it: its timestamp parsed to a `Date` by the schema. */
const TaskSchema = type({ id: 'string', title: 'string', updatedAt: 'string.date.iso.parse' });
const wireTask = { id: '1', title: 'Write the sync ADR', updatedAt: '2026-12-01T09:00:00.000Z' };

describe('defineQuery with a schema', () => {
  it("types data as the schema's output, for a config and a Setup Factory, with no generics", () => {
    const byId = defineQuery({
      handler: async (id: string): Promise<unknown> => ({ ...wireTask, id }),
      tags: (id) => [defineTag((tagId: string) => `task:${tagId}`)(id)],
      schema: TaskSchema,
    });
    const list = defineQuery(() => ({
      handler: async (): Promise<unknown> => [wireTask],
      schema: TaskSchema.array(),
    }));

    expectTypeOf(byId).toEqualTypeOf<QueryDefinition<string, typeof TaskSchema.infer>>();
    expectTypeOf(list).toEqualTypeOf<QueryDefinition<void, (typeof TaskSchema.infer)[]>>();
  });

  it("puts a valid response in data as the schema's output", async () => {
    const byId = defineQuery({
      handler: async (id: string) => ({ ...wireTask, id }),
      schema: TaskSchema,
    });
    const { ref } = mountWithArgs(byId, '1');

    await vi.waitFor(() => expect(ref.status()).toBe('success'));
    expect(ref.data()).toEqual({ ...wireTask, updatedAt: new Date(wireTask.updatedAt) });
  });

  it('reports an invalid response as a SchemaValidationError carrying its issues, keeping it out of data', async () => {
    const list = defineQuery({
      handler: async () => [{ ...wireTask, title: 42 }],
      schema: TaskSchema.array(),
    });
    const { ref } = mount(list);

    await vi.waitFor(() => expect(ref.status()).toBe('error'));
    expect(ref.error()).toBeInstanceOf(SchemaValidationError);
    expect(ref.error()).toBeInstanceOf(Error);
    expect(ref.error()).toMatchObject({
      issues: [{ message: 'must be a string', path: [0, 'title'] }],
    });
    expect(ref.data()).toBeUndefined();
  });

  it('waits for a schema whose validate is async', async () => {
    const issue = { message: 'title is taken' };
    const titleSchema: StandardSchemaV1<string, string> = {
      '~standard': {
        version: 1,
        vendor: 'test',
        validate: async (value) =>
          value === 'taken' ? { issues: [issue] } : { value: String(value) },
      },
    };
    const title = defineQuery({ handler: async (value: string) => value, schema: titleSchema });
    const valid = mountWithArgs(title, 'free');
    const invalid = mountWithArgs(title, 'taken');

    await vi.waitFor(() => expect(valid.ref.data()).toBe('free'));
    await vi.waitFor(() => expect(invalid.ref.error()).toBeInstanceOf(SchemaValidationError));
    expect(invalid.ref.error()).toMatchObject({ issues: [issue] });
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

  it('reports a throwing handler as the error status, holding exactly the thrown value', async () => {
    // Not an Error, and thrown before any promise exists: it must still arrive untouched.
    const failure = { code: 503 };
    const list = defineQuery({
      handler: (): Promise<Task[]> => {
        throw failure;
      },
    });
    const { ref } = mount(list);

    await vi.waitFor(() => expect(ref.status()).toBe('error'));
    expect(ref.error()).toBe(failure);
    expect(ref.isFetching()).toBe(false);
  });

  it('retries nothing automatically after a failed fetch', async () => {
    const handler = vi.fn(async (): Promise<Task[]> => Promise.reject(new Error('backend down')));
    const { fixture, ref } = mount(defineQuery({ handler }));
    await vi.waitFor(() => expect(ref.status()).toBe('error'));

    // A macrotask and a render: anything a failure could schedule has had its chance to run.
    await new Promise((settled) => setTimeout(settled));
    fixture.detectChanges();
    await fixture.whenStable();

    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('fetches again when an errored entry is subscribed again, and a success clears the error', async () => {
    const failure = new Error('backend down');
    const handler = vi
      .fn<() => Promise<Task[]>>()
      .mockRejectedValueOnce(failure)
      .mockResolvedValueOnce(seed);
    const list = defineQuery({ handler });
    const first = mount(list);
    await vi.waitFor(() => expect(first.ref.status()).toBe('error'));
    first.fixture.destroy();

    const { ref } = mount(list);

    expect(ref.isFetching()).toBe(true);
    await vi.waitFor(() =>
      expect(snapshot(ref)).toEqual({
        status: 'success',
        data: seed,
        isLoading: false,
        isFetching: false,
      }),
    );
    expect(ref.error()).toBeUndefined();
    expect(handler).toHaveBeenCalledTimes(2);
  });

  it('works with no provider set up, taking no args for a zero-arg query', () => {
    const list = defineQuery({ handler: async () => seed });
    let ref: QueryRef<Task[]> | undefined;

    // A bare TestBed: no provideGyro, no other provider.
    TestBed.runInInjectionContext(() => (ref = injectQuery(list)));

    expect(ref?.status()).toBe('pending');
    expectTypeOf(injectQuery<Task[]>).parameters.toEqualTypeOf<
      [QueryDefinition<void, Task[]>, QueryOptions?]
    >();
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

describe('injectQuery with args', () => {
  it('calls the handler and resolves the tags with the current args', () => {
    const handler = vi.fn(async (id: string) => seed.find((task) => task.id === id));
    const tags = vi.fn((id: string): Tag[] => [defineTag((tagId: string) => `task:${tagId}`)(id)]);
    mountWithArgs(defineQuery({ tags, handler }), '1');

    expect(handler).toHaveBeenCalledWith('1', { signal: expect.any(AbortSignal) });
    expect(tags).toHaveBeenCalledWith('1');
  });

  it('resets to an empty loading entry when the args change, until the new data arrives', async () => {
    const { query, calls } = controlledQueryByArgs<string>();
    const { ref, setArgs } = mountWithArgs(query, '1');
    calls[0].resolve(seed[0]);
    await vi.waitFor(() => expect(ref.data()).toEqual(seed[0]));

    setArgs('2');

    expect(snapshot(ref)).toEqual({
      status: 'pending',
      data: undefined,
      isLoading: true,
      isFetching: true,
    });
    calls[1].resolve(seed[1]);
    await vi.waitFor(() => expect(ref.data()).toEqual(seed[1]));
    expect(ref.status()).toBe('success');
  });

  it('shows an already cached entry at once when the args change back to it, fetching nothing', async () => {
    const { query, handler, calls } = controlledQueryByArgs<string>();
    const { ref, setArgs } = mountWithArgs(query, '1');
    calls[0].resolve(seed[0]);
    await vi.waitFor(() => expect(ref.data()).toEqual(seed[0]));
    setArgs('2');
    calls[1].resolve(seed[1]);
    await vi.waitFor(() => expect(ref.data()).toEqual(seed[1]));

    setArgs('1');

    expect(snapshot(ref)).toEqual({
      status: 'success',
      data: seed[0],
      isLoading: false,
      isFetching: false,
    });
    expect(handler).toHaveBeenCalledTimes(2);
  });

  it('lands a late result in its own entry, never under the new args', async () => {
    const { query, handler, calls } = controlledQueryByArgs<string>();
    const { ref, setArgs } = mountWithArgs(query, '1');
    setArgs('2');

    calls[0].resolve(seed[0]);
    // A macrotask: every microtask the late fetch settles in has run.
    await new Promise((settled) => setTimeout(settled));

    expect(ref.data()).toBeUndefined();
    expect(ref.isLoading()).toBe(true);
    setArgs('1');
    expect(ref.data()).toEqual(seed[0]);
    expect(handler).toHaveBeenCalledTimes(2);
  });

  it('reports idle and sends no request while the args are SKIP, then fetches once they exist', () => {
    const { query, handler } = controlledQueryByArgs<string>();
    const { ref, setArgs } = mountWithArgs(query, SKIP);

    expect(snapshot(ref)).toEqual({
      status: 'idle',
      data: undefined,
      isLoading: false,
      isFetching: false,
    });
    expect(handler).not.toHaveBeenCalled();

    setArgs('1');

    expect(ref.status()).toBe('pending');
    expect(handler).toHaveBeenCalledWith('1', expect.anything());
  });

  it('shares one entry and one request between args with the same values in any key order', () => {
    const { query, handler } = controlledQueryByArgs<{
      status: string;
      owner: string;
      search?: string;
    }>();
    mountWithArgs(query, { status: 'open', owner: 'ana' });
    const { setArgs } = mountWithArgs(query, { owner: 'ana', status: 'open', search: undefined });
    setArgs({ owner: 'ana', status: 'open' });

    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('takes a signal input as args and rejects args of the wrong type', () => {
    const byId = defineQuery({
      handler: async (id: string) => seed.find((task) => task.id === id),
    });

    @Component({ selector: 'lib-input-host', template: '' })
    class Host {
      readonly id = input.required<string>();
      readonly task = injectQuery(byId, this.id);
    }
    const fixture = TestBed.createComponent(Host);
    fixture.componentRef.setInput('id', '2');
    fixture.detectChanges();

    expect(fixture.componentInstance.task.status()).toBe('pending');
    expectTypeOf(fixture.componentInstance.task).toEqualTypeOf<QueryRef<Task | undefined>>();
    TestBed.runInInjectionContext(() => {
      // @ts-expect-error byId takes a string id
      injectQuery(byId, () => 2);
      // @ts-expect-error byId needs its args
      injectQuery(byId);
    });
  });
});

describe('idle entries', () => {
  /** Builds a query by id that resolves at once, counting its calls per id. */
  function instantQueryById() {
    const handler = vi.fn(async (id: string): Promise<Task> => ({ id, title: `Task ${id}` }));
    return { byId: defineQuery({ handler }), handler };
  }

  /** How many times `handler` was called with `id`. */
  const callsFor = (handler: { mock: { calls: unknown[][] } }, id: string) =>
    handler.mock.calls.filter(([args]) => args === id).length;

  it('keeps an entry fetching when its last subscriber leaves, caching its result for the next one', async () => {
    const { list, handler, response } = controlledQuery();
    const first = mount(list);
    first.fixture.destroy();

    response.resolve(seed);
    await new Promise((settled) => setTimeout(settled));
    const { ref } = mount(list);

    expect(snapshot(ref)).toEqual({
      status: 'success',
      data: seed,
      isLoading: false,
      isFetching: false,
    });
    expect(handler).toHaveBeenCalledTimes(1);
    // The signal aborts only on `reset()`, never because subscribers left.
    expect(handler.mock.calls[0]).toEqual([
      undefined,
      { signal: expect.objectContaining({ aborted: false }) },
    ]);
  });

  it('evicts the idle entry used least recently once the bound is passed, and fetches it again', async () => {
    expectTypeOf(provideGyro).returns.toEqualTypeOf<EnvironmentProviders>();
    TestBed.configureTestingModule({ providers: [provideGyro({ maxIdleEntries: 2 })] });
    const { byId, handler } = instantQueryById();
    const { ref, setArgs } = mountWithArgs(byId, '1');
    const show = async (id: string | typeof SKIP) => {
      setArgs(id);
      if (id !== SKIP) await vi.waitFor(() => expect(ref.data()?.id).toBe(id));
    };
    await show('1');
    await show('2');
    await show('3');
    // Idle, least recent first: 2, 3. Using 1 again makes 2 the least recent once 1 goes idle.
    await show('1');

    await show(SKIP);

    expect(handler).toHaveBeenCalledTimes(3);
    await show('3');
    await show('1');
    expect(handler).toHaveBeenCalledTimes(3);
    await show('2');
    expect(callsFor(handler, '2')).toBe(2);
  });

  it('keeps an idle entry a component moves back to while the set is full, shared with the next subscriber', async () => {
    TestBed.configureTestingModule({ providers: [provideGyro({ maxIdleEntries: 1 })] });
    const { byId, handler } = instantQueryById();
    const first = mountWithArgs(byId, '1');
    await vi.waitFor(() => expect(first.ref.status()).toBe('success'));
    first.setArgs('2');
    await vi.waitFor(() => expect(first.ref.data()?.id).toBe('2'));

    // Leaving 2 overflows the set while 1, already looked up, is not yet subscribed.
    first.setArgs('1');
    const second = mountWithArgs(byId, '1');

    expect(first.ref.data()).toEqual({ id: '1', title: 'Task 1' });
    expect(second.ref.data()).toEqual({ id: '1', title: 'Task 1' });
    expect(handler).toHaveBeenCalledTimes(2);
  });

  it('keeps 100 idle entries when no bound is configured', async () => {
    const { byId, handler } = instantQueryById();
    const { ref, setArgs } = mountWithArgs(byId, '0');
    for (let id = 1; id <= 100; id++) setArgs(String(id));
    setArgs(SKIP);
    await new Promise((settled) => setTimeout(settled));

    setArgs('1');
    expect(ref.data()?.id).toBe('1');
    setArgs('0');
    expect(ref.isFetching()).toBe(true);
    expect(callsFor(handler, '0')).toBe(2);
  });

  it('never evicts an entry that has a subscriber, whatever the bound', async () => {
    TestBed.configureTestingModule({ providers: [provideGyro({ maxIdleEntries: 0 })] });
    const { byId, handler } = instantQueryById();
    const held = mountWithArgs(byId, '1');
    await vi.waitFor(() => expect(held.ref.status()).toBe('success'));
    const other = mountWithArgs(byId, '2');
    other.setArgs('3');
    other.setArgs(SKIP);

    const { ref } = mountWithArgs(byId, '1');

    expect(ref.data()).toEqual({ id: '1', title: 'Task 1' });
    expect(held.ref.data()).toEqual({ id: '1', title: 'Task 1' });
    expect(callsFor(handler, '1')).toBe(1);
  });

  it('drops every entry as soon as its last subscriber leaves when the bound is 0', async () => {
    TestBed.configureTestingModule({ providers: [provideGyro({ maxIdleEntries: 0 })] });
    const handler = vi.fn(async () => seed);
    const list = defineQuery({ handler });
    const first = mount(list);
    await vi.waitFor(() => expect(first.ref.status()).toBe('success'));
    first.fixture.destroy();

    const { ref } = mount(list);

    expect(snapshot(ref)).toEqual({
      status: 'pending',
      data: undefined,
      isLoading: true,
      isFetching: true,
    });
    expect(handler).toHaveBeenCalledTimes(2);
  });

  it('lands the late result of an entry evicted mid-fetch nowhere, leaving the newer entry for its args alone', async () => {
    TestBed.configureTestingModule({ providers: [provideGyro({ maxIdleEntries: 0 })] });
    const { query, calls } = controlledQueryByArgs<string>();
    const first = mountWithArgs(query, '1');
    first.fixture.destroy();
    const { ref } = mountWithArgs(query, '1');

    calls[0].resolve({ id: '1', title: 'Stale' });
    await new Promise((settled) => setTimeout(settled));

    expect(snapshot(ref)).toEqual({
      status: 'pending',
      data: undefined,
      isLoading: true,
      isFetching: true,
    });
    calls[1].resolve(seed[0]);
    await vi.waitFor(() => expect(ref.data()).toEqual(seed[0]));
  });

  it('keeps the default bound when maxIdleEntries is given as undefined', async () => {
    TestBed.configureTestingModule({ providers: [provideGyro({ maxIdleEntries: undefined })] });
    const handler = vi.fn(async () => seed);
    const list = defineQuery({ handler });
    const first = mount(list);
    await vi.waitFor(() => expect(first.ref.status()).toBe('success'));
    first.fixture.destroy();

    const { ref } = mount(list);

    expect(ref.data()).toEqual(seed);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('counts an entry the args moved off before it was subscribed toward the bound, evicting it in turn', async () => {
    TestBed.configureTestingModule({ providers: [provideGyro({ maxIdleEntries: 1 })] });
    const { byId, handler } = instantQueryById();
    const { ref, setArgs, args } = mountWithArgs(byId, '1');
    const show = async (id: string) => {
      setArgs(id);
      await vi.waitFor(() => expect(ref.data()?.id).toBe(id));
    };
    await show('1');
    await show('2');

    // 1 is idle. Reading the ref looks it up; the args move on before a render subscribes it.
    args.set('1');
    expect(ref.data()?.id).toBe('1');
    await show('3');
    // Idle, least recent first: 2, 1, so 2 is evicted. Leaving 3 evicts 1 in turn.
    await show('4');

    await show('1');
    expect(callsFor(handler, '1')).toBe(2);
  });

  it('keeps the subscribed entry when the args move off and back to it before a render', async () => {
    TestBed.configureTestingModule({ providers: [provideGyro({ maxIdleEntries: 1 })] });
    const { byId, handler } = instantQueryById();
    const { fixture, ref, setArgs, args } = mountWithArgs(byId, '1');
    await vi.waitFor(() => expect(ref.status()).toBe('success'));
    setArgs('2');
    await vi.waitFor(() => expect(ref.data()?.id).toBe('2'));

    // The ref is read on each args, as a template would, before the render subscribes.
    args.set('3');
    ref.data();
    args.set('2');
    ref.data();
    fixture.detectChanges();

    expect(ref.data()).toEqual({ id: '2', title: 'Task 2' });
    expect(ref.isFetching()).toBe(false);
    expect(callsFor(handler, '2')).toBe(1);
  });

  it('keeps the subscribed entry through an args round trip even when the bound is 0', async () => {
    TestBed.configureTestingModule({ providers: [provideGyro({ maxIdleEntries: 0 })] });
    const { byId, handler } = instantQueryById();
    const { fixture, ref, args } = mountWithArgs(byId, '2');
    await vi.waitFor(() => expect(ref.status()).toBe('success'));

    // The ref is read on each args, as a template would, before the render re-runs its effect.
    args.set('3');
    ref.data();
    args.set('2');
    ref.data();
    fixture.detectChanges();

    expect(ref.data()).toEqual({ id: '2', title: 'Task 2' });
    expect(ref.isFetching()).toBe(false);
    expect(callsFor(handler, '2')).toBe(1);
  });

  it('counts an entry a ref looked up but was destroyed before subscribing toward the bound', async () => {
    TestBed.configureTestingModule({ providers: [provideGyro({ maxIdleEntries: 1 })] });
    const { byId, handler } = instantQueryById();
    const { ref, setArgs } = mountWithArgs(byId, '1');
    await vi.waitFor(() => expect(ref.status()).toBe('success'));
    setArgs('2');
    await vi.waitFor(() => expect(ref.data()?.id).toBe('2'));

    @Component({ selector: 'lib-unrendered-host', template: '' })
    class UnrenderedHost {
      readonly task = injectQuery(byId, () => '1');
    }
    const unrendered = TestBed.createComponent(UnrenderedHost);
    // Reading the ref looks 1 up, out of the idle set; the component is gone before it renders.
    unrendered.componentInstance.task.data();
    unrendered.destroy();
    // Idle, least recent first: 1, 2, so 1 is evicted.
    setArgs(SKIP);

    setArgs('1');
    expect(ref.isFetching()).toBe(true);
    expect(callsFor(handler, '1')).toBe(2);
  });

  it('never leaves a ref on an entry evicted before it subscribed, so its args keep one shared entry', async () => {
    TestBed.configureTestingModule({ providers: [provideGyro({ maxIdleEntries: 0 })] });
    const { byId, handler } = instantQueryById();
    const leaving = mountWithArgs(byId, '1');
    await vi.waitFor(() => expect(leaving.ref.status()).toBe('success'));

    @Component({ selector: 'lib-late-host', template: '' })
    class LateHost {
      readonly task = injectQuery(byId, () => '1');
    }
    const late = TestBed.createComponent(LateHost);
    // Reading the ref looks its entry up; the component subscribes only on its first render.
    late.componentInstance.task.data();
    leaving.fixture.destroy();
    late.detectChanges();
    const joining = mountWithArgs(byId, '1');
    await vi.waitFor(() => expect(joining.ref.status()).toBe('success'));
    late.destroy();

    const { ref } = mountWithArgs(byId, '1');

    expect(ref.data()).toEqual({ id: '1', title: 'Task 1' });
    expect(handler).toHaveBeenCalledTimes(2);
  });
});

describe('on the server platform', () => {
  beforeEach(() =>
    TestBed.configureTestingModule({ providers: [{ provide: PLATFORM_ID, useValue: 'server' }] }),
  );

  it('stays pending with no data, never calling the handler', async () => {
    const { list, handler } = controlledQuery();
    const { fixture, ref } = mount(list);
    await fixture.whenStable();

    expect(snapshot(ref)).toEqual({
      status: 'pending',
      data: undefined,
      isLoading: false,
      isFetching: false,
    });
    expect(handler).not.toHaveBeenCalled();
  });

  it('reports idle while the args are SKIP, and pending without a call once they exist', () => {
    const { query, handler } = controlledQueryByArgs<string>();
    const { ref, setArgs } = mountWithArgs(query, SKIP);

    expect(ref.status()).toBe('idle');
    setArgs('1');

    expect(ref.status()).toBe('pending');
    expect(handler).not.toHaveBeenCalled();
  });

  it('throws nothing and leaves no timer behind, mounted or destroyed', async () => {
    vi.useFakeTimers();
    try {
      const { list } = controlledQuery();
      const { fixture } = mount(list);
      const other = mountWithArgs(controlledQueryByArgs<string>().query, '1');
      other.setArgs('2');
      fixture.destroy();
      other.fixture.destroy();

      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('never fires network work when ref.invalidate() is called on the server platform', async () => {
    const { list, handler } = controlledQuery();
    const { fixture, ref } = mount(list);

    ref.invalidate();
    await fixture.whenStable();

    expect(handler).not.toHaveBeenCalled();
    expect(ref.isFetching()).toBe(false);
  });
});

describe('QueryRef.invalidate', () => {
  it('refetches the active entry while keeping prior data visible', async () => {
    const { query, handler, calls } = controlledQueryByArgs<string>();
    const { ref } = mountWithArgs(query, '1');

    calls[0].resolve({ id: '1', title: 'v1' });
    await vi.waitFor(() => expect(ref.status()).toBe('success'));

    ref.invalidate();

    expect(handler).toHaveBeenCalledTimes(2);
    expect(ref.data()).toEqual({ id: '1', title: 'v1' });
    expect(ref.isFetching()).toBe(true);
    expect(ref.isLoading()).toBe(false);

    calls[1].resolve({ id: '1', title: 'v2' });
    await vi.waitFor(() => expect(ref.data()).toEqual({ id: '1', title: 'v2' }));
    expect(ref.isFetching()).toBe(false);
  });

  it('queues a Trailing Refetch when called while already fetching', async () => {
    const { query, handler, calls } = controlledQueryByArgs<string>();
    const { ref } = mountWithArgs(query, '1');

    expect(handler).toHaveBeenCalledTimes(1);

    ref.invalidate();
    ref.invalidate();

    expect(handler).toHaveBeenCalledTimes(1);

    calls[0].resolve({ id: '1', title: 'v1' });
    await vi.waitFor(() => expect(handler).toHaveBeenCalledTimes(2));
    expect(ref.isFetching()).toBe(true);

    calls[1].resolve({ id: '1', title: 'v2' });
    await vi.waitFor(() => expect(ref.data()).toEqual({ id: '1', title: 'v2' }));
    expect(ref.isFetching()).toBe(false);
    expect(handler).toHaveBeenCalledTimes(2);
  });

  it('does nothing when the query is currently SKIPped', () => {
    const { query, handler } = controlledQueryByArgs<string>();
    const { ref } = mountWithArgs(query, SKIP);

    ref.invalidate();

    expect(handler).not.toHaveBeenCalled();
    expect(ref.status()).toBe('idle');
    expect(ref.isFetching()).toBe(false);
  });

  it('isolates ref.invalidate() per root injector', async () => {
    const { query, handler, calls } = controlledQueryByArgs<string>();
    const first = mountWithArgs(query, '1');
    calls[0].resolve({ id: '1', title: 'injector-1' });
    await vi.waitFor(() => expect(first.ref.status()).toBe('success'));

    TestBed.resetTestingModule();
    const second = mountWithArgs(query, '1');
    calls[1].resolve({ id: '1', title: 'injector-2' });
    await vi.waitFor(() => expect(second.ref.status()).toBe('success'));

    first.ref.invalidate();
    expect(handler).toHaveBeenCalledTimes(2);
    expect(second.ref.isFetching()).toBe(false);

    second.ref.invalidate();
    expect(handler).toHaveBeenCalledTimes(3);
    expect(second.ref.isFetching()).toBe(true);
  });
});

describe('injectQuery — Subscribable handlers', () => {
  it('infers query args, data, and schema output type from a Subscribable handler identically to Promise', () => {
    const TaskSchema = type({ id: 'string', title: 'string' });
    const byIdTag = defineTag((id: string) => `task:${id}`);
    const listSub = controlledSubscribable<Task[]>().subscribable;
    const itemSub = controlledSubscribable<Task>().subscribable;
    const unknownSub = controlledSubscribable<unknown>().subscribable;

    const list = defineQuery({ handler: () => listSub });
    const byId = defineQuery({
      handler: (_id: string) => itemSub,
      tags: (id) => [byIdTag(id)],
    });
    const validated = defineQuery({
      handler: () => unknownSub,
      schema: TaskSchema,
    });

    expectTypeOf(list).toEqualTypeOf<QueryDefinition<void, Task[]>>();
    expectTypeOf(byId).toEqualTypeOf<QueryDefinition<string, Task>>();
    expectTypeOf(validated).toEqualTypeOf<QueryDefinition<void, typeof TaskSchema.infer>>();
  });

  it('resolves on the first next emission and immediately unsubscribes, ignoring later emissions', async () => {
    const ctrl = controlledSubscribable<Task[]>();
    const list = defineQuery({ handler: () => ctrl.subscribable });
    const { ref } = mount(list);

    expect(ctrl.subscribe).toHaveBeenCalledTimes(1);
    expect(ref.isLoading()).toBe(true);

    ctrl.next(seed);
    await vi.waitFor(() => expect(ref.status()).toBe('success'));
    expect(ref.data()).toEqual(seed);
    expect(ctrl.unsubscribe).toHaveBeenCalledTimes(1);

    // A second emission on a multi-emission source must not overwrite the settled data.
    ctrl.next([{ id: '99', title: 'Late emission' }]);
    await Promise.resolve();
    expect(ref.data()).toEqual(seed);
  });

  it('resolves cleanly and still unsubscribes when a Subscribable emits synchronously inside subscribe()', async () => {
    const sync = syncSubscribable(seed);
    const list = defineQuery({ handler: () => sync.subscribable });

    const { ref } = mount(list);

    await vi.waitFor(() => expect(ref.status()).toBe('success'));
    expect(ref.data()).toEqual(seed);
    expect(sync.unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('rejects with an Error when a Subscribable completes without emitting', async () => {
    const ctrl = controlledSubscribable<Task[]>();
    const list = defineQuery({ handler: () => ctrl.subscribable });
    const { ref } = mount(list);

    ctrl.complete();

    await vi.waitFor(() => expect(ref.status()).toBe('error'));
    expect(ref.error()).toBeInstanceOf(Error);
  });

  it('propagates the exact untouched error value emitted by a Subscribable', async () => {
    const ctrl = controlledSubscribable<Task[]>();
    const list = defineQuery({ handler: () => ctrl.subscribable });
    const { ref } = mount(list);
    const httpError = { status: 503, message: 'Service Unavailable' };

    ctrl.error(httpError);

    await vi.waitFor(() => expect(ref.status()).toBe('error'));
    expect(ref.error()).toBe(httpError);
  });

  it('validates emitted values through an optional Standard Schema and surfaces SchemaValidationError on failure', async () => {
    const TaskSchema = type({ id: 'string', title: 'string' });
    const good = controlledSubscribable<unknown>();
    const goodQuery = defineQuery({ handler: () => good.subscribable, schema: TaskSchema });
    const { ref: goodRef } = mountWithArgs(
      defineQuery({
        handler: (_id: string) => good.subscribable,
        schema: TaskSchema,
      }),
      '1',
    );
    expectTypeOf(goodQuery).toEqualTypeOf<QueryDefinition<void, typeof TaskSchema.infer>>();

    good.next(seed[0]);
    await vi.waitFor(() => expect(goodRef.status()).toBe('success'));
    expect(goodRef.data()).toEqual(seed[0]);

    const bad = controlledSubscribable<unknown>();
    const badQuery = defineQuery({ handler: () => bad.subscribable, schema: TaskSchema });
    @Component({ selector: 'lib-bad-schema-host', template: '' })
    class BadHost {
      readonly item = injectQuery(badQuery);
    }
    const fixture = TestBed.createComponent(BadHost);
    fixture.detectChanges();

    bad.next({ id: 123 });
    await vi.waitFor(() => expect(fixture.componentInstance.item.status()).toBe('error'));
    expect(fixture.componentInstance.item.error()).toBeInstanceOf(SchemaValidationError);
  });

  it('immediately unsubscribes an in-flight Subscribable when ctx.signal aborts on query cancellation', async () => {
    const ctrl = controlledSubscribable<Task>();
    const byId = defineQuery({ handler: (_id: string) => ctrl.subscribable });
    const controller = new AbortController();

    const pending = byId.setup().handler('1', { signal: controller.signal });
    expect(ctrl.subscribe).toHaveBeenCalledTimes(1);
    expect(ctrl.unsubscribe).not.toHaveBeenCalled();

    controller.abort();
    expect(ctrl.unsubscribe).toHaveBeenCalledTimes(1);
    await expect(pending).rejects.toThrow();
  });

  it('immediately unsubscribes an in-flight Subscribable when injectGyro().reset() runs', () => {
    const ctrl = controlledSubscribable<Task[]>();
    const list = defineQuery({ handler: () => ctrl.subscribable });
    mount(list);
    const gyro = TestBed.runInInjectionContext(() => injectGyro());

    expect(ctrl.subscribe).toHaveBeenCalledTimes(1);
    expect(ctrl.unsubscribe).not.toHaveBeenCalled();

    gyro.reset();
    expect(ctrl.unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('rejects without calling subscribe() when ctx.signal is already aborted', async () => {
    const gyro = TestBed.runInInjectionContext(() => injectGyro());
    const ctrl = controlledSubscribable<Task[]>();
    const list = defineQuery({
      handler: () => {
        gyro.reset();
        return ctrl.subscribable;
      },
    });

    const { ref } = mount(list);
    await Promise.resolve();

    expect(ctrl.subscribe).not.toHaveBeenCalled();
    expect(ref.status()).toBe('idle');
  });
});
