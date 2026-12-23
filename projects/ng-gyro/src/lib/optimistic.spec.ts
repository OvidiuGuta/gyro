import { effect, ErrorHandler, PLATFORM_ID, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { defineChannel, type ChannelControls } from './channel';
import { provideGyro } from './config';
import type { GyroCache } from './gyro-cache';
import { SKIP } from './inject-query';
import { defineMutation, type MutationDefinition, type OptimisticContext } from './mutation';
import {
  deferred,
  getGyro,
  mountMutation,
  mountQuery,
  mountWithArgs,
  queuedQuery,
  queuedQueryByArgs,
  settled,
} from './spec-helpers';
import { defineTag, type Tag } from './tag';

interface Task {
  id: string;
  title: string;
}

interface RenameArgs {
  id: string;
  title: string;
}

const tasksTag = defineTag<Task[]>('tasks');
const taskTag = defineTag<Task, [id: string]>((id) => `task:${id}`);

/** Builds a mutation whose handler creates a controllable deferred per call. */
function queuedMutation<TArgs = void>(
  optimistic?: (args: TArgs, ctx: OptimisticContext) => void,
  invalidates: readonly Tag[] = [],
) {
  const calls: ReturnType<typeof deferred<string>>[] = [];
  const handler = vi.fn((_args: TArgs) => {
    const call = deferred<string>();
    calls.push(call);
    return call.promise;
  });
  // Safe, both casts: `defineMutation` swaps `TArgs` for `void` only when it is `unknown`, which no
  // test passes.
  const mutation = defineMutation({
    handler,
    optimistic: optimistic as never,
    invalidates,
  }) as MutationDefinition<TArgs, string>;
  return { mutation, handler, calls };
}

/** Renames a task on its detail entry and in every cached list. */
function rename({ id, title }: RenameArgs, ctx: OptimisticContext) {
  ctx.update(taskTag(id), (task) => ({ ...task, title }));
  ctx.update(tasksTag(), (list) =>
    list.map((task) => (task.id === id ? { ...task, title } : task)),
  );
}

/** Runs `act` and returns each distinct value `read` gives in turn, checking after every microtask. */
async function valuesDuring<T>(read: () => T, act: () => void): Promise<T[]> {
  const seen = [read()];
  const note = () => {
    const value = read();
    if (JSON.stringify(value) !== JSON.stringify(seen.at(-1))) seen.push(value);
  };
  act();
  note();
  for (let i = 0; i < 30; i++) {
    await Promise.resolve();
    note();
  }
  return seen;
}

/** Mounts a list query with its first load landed on `data`. */
async function mountLoadedList<TItem>(data: TItem[], tags: readonly Tag[] = []) {
  const list = queuedQuery<TItem[]>(tags);
  const { ref, fixture } = mountQuery(list.query);
  list.calls[0].resolve(data);
  await settled();
  return { ...list, ref, fixture };
}

/** A zero-arg mutation that adds `item` to every cached entry of `query`. */
function appending(query: Parameters<typeof mountQuery<string[]>>[0], item: string) {
  return queuedMutation((_args, ctx) => ctx.update(query, (data) => [...data, item]));
}

/** Provides an `ErrorHandler` that records what it gets. */
function recordErrors() {
  const handleError = vi.fn();
  TestBed.configureTestingModule({
    providers: [{ provide: ErrorHandler, useValue: { handleError } }],
  });
  return handleError;
}

describe('defineMutation optimistic — types', () => {
  it("infers the mutation's args and the data and args of each update, and offers no other cache operation", () => {
    const detail = queuedQueryByArgs<string, Task>();
    const save = defineMutation({
      handler: async (input: RenameArgs) => input.id.length,
      optimistic: (input, ctx) => {
        expectTypeOf(input).toEqualTypeOf<RenameArgs>();
        expectTypeOf(ctx).toEqualTypeOf<OptimisticContext>();
        expectTypeOf(ctx.update).toEqualTypeOf<GyroCache['update']>();
        expectTypeOf(ctx.getQueryData(detail.query, input.id)).toEqualTypeOf<Task | undefined>();
        ctx.update(detail.query, (task, id) => {
          expectTypeOf(task).toEqualTypeOf<Task>();
          expectTypeOf(id).toEqualTypeOf<string>();
          return task;
        });
        ctx.update(taskTag(input.id), (task) => {
          expectTypeOf(task).toEqualTypeOf<Task>();
          return task;
        });
        // @ts-expect-error a guess is never written as confirmed data
        expect(ctx.setQueryData).toBeUndefined();
        // @ts-expect-error refetching is `invalidates`' job
        expect(ctx.invalidate).toBeUndefined();
      },
    });
    const ping = defineMutation({
      handler: async () => 'pong',
      optimistic: (args) => expectTypeOf(args).toEqualTypeOf<void>(),
    });

    expectTypeOf(save).toEqualTypeOf<MutationDefinition<RenameArgs, number>>();
    expectTypeOf(ping).toEqualTypeOf<MutationDefinition<void, string>>();
    defineMutation({
      handler: async (input: RenameArgs) => input.id,
      // @ts-expect-error optimistic args must match the handler's args
      optimistic: (input: number) => void input,
    });
    void mountMutation(save).ref.mutateAsync({ id: '1', title: 'new' });
    expect.assertions(2);
  });
});

describe('defineMutation optimistic — settlement', () => {
  it('shows the change on every targeted entry before the handler runs, then never the old value on the way to the refetched data', async () => {
    const list = await mountLoadedList<Task>([{ id: '1', title: 'old' }], [tasksTag()]);
    const detail = queuedQueryByArgs<string, Task>((id) => [taskTag(id)]);
    const detailHost = mountWithArgs(detail.query, '1');
    detail.calls[0].resolve({ id: '1', title: 'old' });
    await settled();
    const save = queuedMutation(rename);
    const atHandler: (string | undefined)[] = [];
    save.handler.mockImplementationOnce(() => {
      atHandler.push(detailHost.ref.data()?.title);
      const call = deferred<string>();
      save.calls.push(call);
      return call.promise;
    });
    const { ref } = mountMutation(save.mutation);

    ref.mutate({ id: '1', title: 'new' });
    expect(atHandler).toEqual(['new']);
    expect(detailHost.ref.data()).toEqual({ id: '1', title: 'new' });
    expect(list.ref.data()).toEqual([{ id: '1', title: 'new' }]);
    expect(list.ref.isFetching()).toBe(false);

    const seen = await valuesDuring(
      () => ({
        titles: [detailHost.ref.data()?.title, list.ref.data()?.[0].title],
        // The refetches have started by the time the ref settles.
        settledWithoutRefetch: ref.status() === 'success' && !list.ref.isFetching(),
      }),
      () => save.calls[0].resolve('saved'),
    );
    expect(seen).toEqual([{ titles: ['new', 'new'], settledWithoutRefetch: false }]);
    expect(ref.status()).toBe('success');

    detail.calls[1].resolve({ id: '1', title: 'new (server)' });
    list.calls[1].resolve([{ id: '1', title: 'new (server)' }]);
    await settled();
    expect(detailHost.ref.data()?.title).toBe('new (server)');
    expect(list.ref.data()?.[0].title).toBe('new (server)');
  });

  it('shows the confirmed change to a handler that reads it as its refetch starts', async () => {
    const seen: unknown[] = [];
    const list = queuedQuery<string[]>();
    const { ref } = mountQuery(list.query);
    list.calls[0].resolve(['a']);
    await settled();
    list.handler.mockImplementationOnce(() => {
      seen.push(ref.data());
      return Promise.resolve(['refetched']);
    });
    const save = appending(list.query, 'b');
    mountMutation(save.mutation).ref.mutate();

    save.calls[0].resolve('saved');
    await settled();

    expect(seen).toEqual([['a', 'b']]);
    expect(ref.data()).toEqual(['refetched']);
  });

  it('undoes the change when the mutation fails, in one step with the refetches and before the ref shows the error', async () => {
    const list = await mountLoadedList<Task>([{ id: '1', title: 'old' }], [tasksTag()]);
    const save = queuedMutation(rename);
    const { ref } = mountMutation(save.mutation);
    const failure = new Error('rejected');
    ref.mutate({ id: '1', title: 'new' });

    const seen = await valuesDuring(
      () => [list.ref.data()?.[0].title, list.ref.isFetching(), ref.status()],
      () => save.calls[0].reject(failure),
    );

    expect(seen).toEqual([
      ['new', false, 'pending'],
      ['old', true, 'pending'],
      ['old', true, 'error'],
    ]);
    expect(ref.error()).toBe(failure);
  });

  it.each(['success', 'failure'] as const)(
    'on %s, refetches each changed entry once and marks one with no subscriber stale with no request',
    async (outcome) => {
      const covered = await mountLoadedList(['a'], [tasksTag()]);
      const uncovered = await mountLoadedList(['a']);
      const offscreen = await mountLoadedList(['a']);
      offscreen.fixture.destroy();
      const targets = [covered.query, uncovered.query, offscreen.query];
      const save = queuedMutation(
        (_args, ctx) => {
          // Two updates of one entry still make one refetch.
          for (const query of [...targets, covered.query]) {
            ctx.update(query, (data) => [...data, 'b']);
          }
        },
        [tasksTag()],
      );
      mountMutation(save.mutation).ref.mutate();

      if (outcome === 'success') save.calls[0].resolve('saved');
      else save.calls[0].reject(new Error('rejected'));
      await settled();
      expect(covered.handler).toHaveBeenCalledTimes(2);
      expect(uncovered.handler).toHaveBeenCalledTimes(2);
      expect(offscreen.handler).toHaveBeenCalledTimes(1);

      covered.calls[1].resolve(['refetched']);
      uncovered.calls[1].resolve(['refetched']);
      await settled();
      expect(covered.handler).toHaveBeenCalledTimes(2);
      expect(uncovered.handler).toHaveBeenCalledTimes(2);

      mountQuery(offscreen.query);
      expect(offscreen.handler).toHaveBeenCalledTimes(2);
    },
  );

  it('leaves an entry the update did not change alone, unless invalidates covers it, which runs on success only', async () => {
    const task = { id: 'other', title: 'old' };
    const covered = await mountLoadedList<Task>([task], [tasksTag()]);
    const uncovered = await mountLoadedList<Task>([task]);
    const data = [covered.ref.data(), uncovered.ref.data()];
    const save = queuedMutation<RenameArgs>(
      ({ id, title }, ctx) => {
        for (const { query } of [covered, uncovered]) {
          ctx.update(query, (list) => list.map((t) => (t.id === id ? { ...t, title } : t)));
        }
      },
      [tasksTag()],
    );
    const { ref } = mountMutation(save.mutation);

    ref.mutate({ id: '1', title: 'new' });
    expect(covered.ref.data()).toBe(data[0]);
    expect(uncovered.ref.data()).toBe(data[1]);
    save.calls[0].reject(new Error('rejected'));
    await settled();
    expect(covered.handler).toHaveBeenCalledTimes(1);
    expect(uncovered.handler).toHaveBeenCalledTimes(1);

    ref.mutate({ id: '1', title: 'new' });
    save.calls[1].resolve('saved');
    await settled();
    expect(covered.handler).toHaveBeenCalledTimes(2);
    expect(uncovered.handler).toHaveBeenCalledTimes(1);
  });

  it('undoes the change when invalidates throws, so no guess is kept without its refetch', async () => {
    const list = await mountLoadedList(['a']);
    const bug = new Error('bug in invalidates');
    const save = defineMutation({
      handler: async () => 'saved',
      optimistic: (_args, ctx) => ctx.update(list.query, (data) => [...data, 'b']),
      invalidates: () => {
        throw bug;
      },
    });

    await expect(mountMutation(save).ref.mutateAsync()).rejects.toBe(bug);

    expect(list.ref.data()).toEqual(['a']);
    expect(list.handler).toHaveBeenCalledTimes(2);
  });

  it('settles as usual once the component that called it is destroyed', async () => {
    const list = await mountLoadedList(['a']);
    const save = appending(list.query, 'b');
    for (const settle of [
      () => save.calls[0].resolve('saved'),
      () => save.calls[1].reject(new Error('rejected')),
    ]) {
      const host = mountMutation(save.mutation);
      host.ref.mutate();
      host.fixture.destroy();
      expect(list.ref.data()).toEqual(['a', 'b']);
      settle();
      await settled();
      list.calls.at(-1)?.resolve(['a']);
      await settled();
      expect(list.ref.data()).toEqual(['a']);
    }
    expect(list.handler).toHaveBeenCalledTimes(3);
  });
});

describe('defineMutation optimistic — overlapping mutations', () => {
  it.each([
    { first: 'success', second: 'success', order: [0, 1], between: ['a', 'one', 'two'] },
    { first: 'success', second: 'success', order: [1, 0], between: ['a', 'two', 'one'] },
    { first: 'success', second: 'failure', order: [0, 1], between: ['a', 'one', 'two'] },
    { first: 'success', second: 'failure', order: [1, 0], between: ['a', 'one'] },
    { first: 'failure', second: 'success', order: [0, 1], between: ['a', 'two'] },
    { first: 'failure', second: 'success', order: [1, 0], between: ['a', 'two', 'one'] },
    { first: 'failure', second: 'failure', order: [0, 1], between: ['a', 'two'] },
    { first: 'failure', second: 'failure', order: [1, 0], between: ['a', 'one'] },
  ])(
    'keeps each change until its own mutation settles: first $first, second $second, settling in order $order',
    async ({ first, second, order, between }) => {
      const list = await mountLoadedList(['a']);
      const saves = [appending(list.query, 'one'), appending(list.query, 'two')];
      for (const save of saves) mountMutation(save.mutation).ref.mutate();
      expect(list.ref.data()).toEqual(['a', 'one', 'two']);
      const outcomes = [first, second];
      const settle = async (index: number) => {
        if (outcomes[index] === 'success') saves[index].calls[0].resolve('saved');
        else saves[index].calls[0].reject(new Error('rejected'));
        await settled();
      };

      await settle(order[0]);
      expect(list.ref.data()).toEqual(between);
      expect(list.handler).toHaveBeenCalledTimes(2);

      // The refetch lands under the change still pending.
      list.calls[1].resolve(['server']);
      await settled();
      const pendingItem = ['one', 'two'][order[1]];
      expect(list.ref.data()).toEqual(['server', pendingItem]);

      await settle(order[1]);
      expect(list.ref.data()).toEqual(
        outcomes[order[1]] === 'success' ? ['server', pendingItem] : ['server'],
      );
      expect(list.handler).toHaveBeenCalledTimes(3);
      list.calls[2].resolve(['final']);
      await settled();
      expect(list.ref.data()).toEqual(['final']);
    },
  );

  it('keeps two calls of one mutation apart, though they run the same update', async () => {
    const list = await mountLoadedList(['a']);
    const save = queuedMutation<string>((item, ctx) =>
      ctx.update(list.query, (data) => [...data, item]),
    );
    const { ref } = mountMutation(save.mutation);
    ref.mutate('one');
    ref.mutate('two');

    save.calls[0].reject(new Error('rejected'));
    await settled();

    expect(list.ref.data()).toEqual(['a', 'two']);
  });

  it('keeps the data reference of an entry when a change that does not target it comes and goes', async () => {
    const list = await mountLoadedList(['a']);
    const other = await mountLoadedList(['x']);
    mountMutation(appending(list.query, 'pending').mutation).ref.mutate();
    const shown = list.ref.data();
    const save = appending(other.query, 'y');

    mountMutation(save.mutation).ref.mutate();
    expect(list.ref.data()).toBe(shown);
    save.calls[0].reject(new Error('rejected'));
    await settled();
    expect(list.ref.data()).toBe(shown);
  });

  it.each(['success', 'failure'] as const)(
    'keeps the data reference of an entry with an edit pending when a change that leaves it as it was starts, and ends in %s',
    async (outcome) => {
      const list = await mountLoadedList<Task>([{ id: '1', title: 'old' }], [tasksTag()]);
      const edit = queuedMutation(rename);
      mountMutation(edit.mutation).ref.mutate({ id: '1', title: 'new' });
      const shown = list.ref.data();
      expect(shown).toEqual([{ id: '1', title: 'new' }]);
      const save = queuedMutation(rename);

      mountMutation(save.mutation).ref.mutate({ id: 'other', title: 'newer' });
      expect(list.ref.data()).toBe(shown);
      if (outcome === 'success') save.calls[0].resolve('saved');
      else save.calls[0].reject(new Error('rejected'));
      await settled();

      expect(list.ref.data()).toBe(shown);
      expect(list.handler).toHaveBeenCalledTimes(1);
    },
  );
});

describe('defineMutation optimistic — overlapping server data', () => {
  it('shows a refetch and pushes landing while pending underneath the change, and reveals them on rollback', async () => {
    let controls: ChannelControls<string> | undefined;
    const list = queuedQuery<string[]>([tasksTag()]);
    const channel = defineChannel<string>({
      connect: (opened) => {
        controls = opened;
      },
      onEvent: (item, ctx) => ctx.update(list.query, (data) => [...data, item]),
    });
    TestBed.configureTestingModule({ providers: [provideGyro({ channels: [channel] })] });
    const { ref } = mountQuery(list.query);
    list.calls[0].resolve(['a']);
    await settled();
    const save = appending(list.query, 'pending');
    mountMutation(save.mutation).ref.mutate();
    const gyro = getGyro();

    gyro.invalidate(tasksTag());
    list.calls[1].resolve(['refetched']);
    await settled();
    expect(ref.data()).toEqual(['refetched', 'pending']);
    controls?.emit('pushed');
    expect(ref.data()).toEqual(['refetched', 'pushed', 'pending']);
    gyro.update(list.query, (data) => [...data, 'updated']);
    expect(ref.data()).toEqual(['refetched', 'pushed', 'updated', 'pending']);

    save.calls[0].reject(new Error('rejected'));
    await settled();
    expect(ref.data()).toEqual(['refetched', 'pushed', 'updated']);
  });

  it('shows a direct write underneath the change, and reveals it on rollback', async () => {
    const list = await mountLoadedList(['a']);
    const save = appending(list.query, 'pending');
    mountMutation(save.mutation).ref.mutate();

    getGyro().setQueryData(list.query, ['written']);
    expect(list.ref.data()).toEqual(['written', 'pending']);

    save.calls[0].reject(new Error('rejected'));
    await settled();
    expect(list.ref.data()).toEqual(['written']);
  });

  it.each(['before', 'during'] as const)(
    'applies the change again to a fetch that started %s the mutation and lands after its success, then refetches once',
    async (start) => {
      const list = await mountLoadedList(['a'], [tasksTag()]);
      const save = appending(list.query, 'saved');
      const { ref } = mountMutation(save.mutation);
      if (start === 'before') getGyro().invalidate(tasksTag());
      ref.mutate();
      if (start === 'during') getGyro().invalidate(tasksTag());

      const read = () => list.ref.data();
      expect(await valuesDuring(read, () => save.calls[0].resolve('ok'))).toEqual([['a', 'saved']]);
      expect(list.handler).toHaveBeenCalledTimes(2);
      expect(
        await valuesDuring(read, () => list.calls[1].resolve(['a', 'from the fetch'])),
      ).toEqual([
        ['a', 'saved'],
        ['a', 'from the fetch', 'saved'],
      ]);
      expect(list.handler).toHaveBeenCalledTimes(3);

      list.calls[2].resolve(['a', 'from the fetch', 'saved by the server']);
      await settled();
      expect(read()).toEqual(['a', 'from the fetch', 'saved by the server']);
      expect(list.handler).toHaveBeenCalledTimes(3);
    },
  );

  it('does not apply the change to a fetch that lands after the mutation failed, and refetches once', async () => {
    const list = await mountLoadedList(['a'], [tasksTag()]);
    const save = appending(list.query, 'guess');
    mountMutation(save.mutation).ref.mutate();
    getGyro().invalidate(tasksTag());

    save.calls[0].reject(new Error('rejected'));
    await settled();
    expect(list.ref.data()).toEqual(['a']);
    list.calls[1].resolve(['a', 'from the fetch']);
    await settled();

    expect(list.ref.data()).toEqual(['a', 'from the fetch']);
    expect(list.handler).toHaveBeenCalledTimes(3);
  });

  it('refetches an entry the update started to change only on data that arrived while pending', async () => {
    const list = await mountLoadedList<Task>([], [tasksTag()]);
    const save = queuedMutation(rename);
    mountMutation(save.mutation).ref.mutate({ id: '1', title: 'new' });

    getGyro().setQueryData(list.query, [{ id: '1', title: 'old' }]);
    expect(list.ref.data()).toEqual([{ id: '1', title: 'new' }]);
    save.calls[0].reject(new Error('rejected'));
    await settled();

    expect(list.handler).toHaveBeenCalledTimes(2);
  });

  it('marks an entry stale that the update changed first and later data made unchanged', async () => {
    const list = await mountLoadedList(['a']);
    list.fixture.destroy();
    const save = queuedMutation((_args, ctx) =>
      ctx.update(list.query, (data) => (data.includes('b') ? data : [...data, 'b'])),
    );
    mountMutation(save.mutation).ref.mutate();

    getGyro().setQueryData(list.query, ['a', 'b']);
    save.calls[0].resolve('saved');
    await settled();

    expect(list.handler).toHaveBeenCalledTimes(1);
    mountQuery(list.query);
    expect(list.handler).toHaveBeenCalledTimes(2);
  });

  it('refetches an entry the confirmed update first changes on a fetch landing after the settlement', async () => {
    const list = await mountLoadedList<Task>([], [tasksTag()]);
    const save = queuedMutation(rename);
    getGyro().invalidate(tasksTag());
    mountMutation(save.mutation).ref.mutate({ id: '1', title: 'new' });
    save.calls[0].resolve('saved');
    await settled();

    list.calls[1].resolve([{ id: '1', title: 'old' }]);
    await settled();

    expect(list.ref.data()).toEqual([{ id: '1', title: 'new' }]);
    expect(list.handler).toHaveBeenCalledTimes(3);
  });
});

describe('defineMutation optimistic — entries that come and go', () => {
  it.each(['success', 'failure'] as const)(
    'shows the change in a query first opened while pending, and on %s refetches it once',
    async (outcome) => {
      const list = queuedQuery<string[]>();
      const unchanged = queuedQuery<string[]>();
      const save = queuedMutation((_args, ctx) => {
        ctx.update(list.query, (data) => [...data, 'pending']);
        ctx.update(unchanged.query, (data) => data);
      });
      // Both definitions are known to the cache, though the entries are created later.
      mountMutation(save.mutation).ref.mutate();
      const { ref } = mountQuery(list.query);
      mountQuery(unchanged.query);
      expect(ref.data()).toBeUndefined();
      expect(ref.isLoading()).toBe(true);
      list.calls[0].resolve(['a']);
      unchanged.calls[0].resolve(['a']);
      await settled();
      expect(ref.data()).toEqual(['a', 'pending']);

      if (outcome === 'success') save.calls[0].resolve('saved');
      else save.calls[0].reject(new Error('rejected'));
      await settled();

      expect(ref.data()).toEqual(outcome === 'success' ? ['a', 'pending'] : ['a']);
      expect(list.handler).toHaveBeenCalledTimes(2);
      expect(unchanged.handler).toHaveBeenCalledTimes(2);
    },
  );

  it.each(['success', 'failure'] as const)(
    'on %s, queues one Trailing Refetch for an entry still in its first load, and shows the change on it only if confirmed',
    async (outcome) => {
      const list = queuedQuery<string[]>();
      const { ref } = mountQuery(list.query);
      const save = appending(list.query, 'pending');
      mountMutation(save.mutation).ref.mutate();

      if (outcome === 'success') save.calls[0].resolve('saved');
      else save.calls[0].reject(new Error('rejected'));
      await settled();
      expect(ref.data()).toBeUndefined();
      expect(ref.isLoading()).toBe(true);
      expect(list.handler).toHaveBeenCalledTimes(1);

      list.calls[0].resolve(['a']);
      await settled();
      expect(ref.data()).toEqual(outcome === 'success' ? ['a', 'pending'] : ['a']);
      expect(list.handler).toHaveBeenCalledTimes(2);
      list.calls[1].resolve(['server']);
      await settled();
      expect(ref.data()).toEqual(['server']);
      expect(list.handler).toHaveBeenCalledTimes(2);
    },
  );

  it('does not refetch an entry whose first load landed unchanged by the update before the settlement', async () => {
    const list = queuedQuery<Task[]>([tasksTag()]);
    mountQuery(list.query);
    const save = queuedMutation(rename);
    mountMutation(save.mutation).ref.mutate({ id: '1', title: 'new' });
    list.calls[0].resolve([{ id: '2', title: 'old' }]);
    await settled();

    save.calls[0].resolve('saved');
    await settled();

    expect(list.handler).toHaveBeenCalledTimes(1);
  });

  it.each([
    { does: 'changes', title: 'new', requests: 2 },
    { does: 'leaves unchanged', title: 'old', requests: 1 },
  ])(
    'counts data that landed after the view closed: reopening an entry the failed update $does sends $requests request(s) in all',
    async ({ title, requests }) => {
      const list = queuedQuery<Task[]>([tasksTag()]);
      const { fixture } = mountQuery(list.query);
      const save = queuedMutation<RenameArgs>((args, ctx) =>
        ctx.update(tasksTag(), (tasks) =>
          tasks.map((task) => (task.title === args.title ? task : { ...task, title: args.title })),
        ),
      );
      mountMutation(save.mutation).ref.mutate({ id: '1', title });
      fixture.destroy();
      list.calls[0].resolve([{ id: '1', title: 'old' }]);
      await settled();

      save.calls[0].reject(new Error('rejected'));
      await settled();
      expect(list.handler).toHaveBeenCalledTimes(1);

      mountQuery(list.query);
      expect(list.handler).toHaveBeenCalledTimes(requests);
    },
  );

  it.each(['a write', 'an update', 'a refetch'] as const)(
    'refetches an entry whose data the update changed, though nothing read it before %s replaced it',
    async (replacement) => {
      const list = await mountLoadedList<Task>([], [tasksTag()]);
      const save = queuedMutation(rename);
      mountMutation(save.mutation).ref.mutate({ id: '1', title: 'new' });
      const gyro = getGyro();
      gyro.setQueryData(list.query, [{ id: '1', title: 'old' }]);

      if (replacement === 'a write') gyro.setQueryData(list.query, []);
      if (replacement === 'an update') gyro.update(list.query, () => []);
      if (replacement === 'a refetch') {
        gyro.invalidate(tasksTag());
        list.calls[1].resolve([]);
        await settled();
      }
      expect(gyro.getQueryData(list.query)).toEqual([]);
      const requests = list.handler.mock.calls.length;
      save.calls[0].reject(new Error('rejected'));
      await settled();

      expect(list.handler).toHaveBeenCalledTimes(requests + 1);
    },
  );

  it.each(['success', 'failure'] as const)(
    'on %s, queues no refetch for an entry the update left unchanged while a refetch of it runs',
    async (outcome) => {
      const list = await mountLoadedList<Task>([{ id: '2', title: 'old' }], [tasksTag()]);
      const save = queuedMutation(rename);
      getGyro().invalidate(tasksTag());
      mountMutation(save.mutation).ref.mutate({ id: '1', title: 'new' });

      if (outcome === 'success') save.calls[0].resolve('saved');
      else save.calls[0].reject(new Error('rejected'));
      await settled();
      list.calls[1].resolve([{ id: '2', title: 'refetched' }]);
      await settled();

      expect(list.ref.data()).toEqual([{ id: '2', title: 'refetched' }]);
      expect(list.handler).toHaveBeenCalledTimes(2);
    },
  );

  it('neither revives nor requests an entry evicted while pending, and treats its successor as a new entry', async () => {
    TestBed.configureTestingModule({ providers: [provideGyro({ maxIdleEntries: 1 })] });
    const detail = queuedQueryByArgs<string, Task>((id) => [taskTag(id)]);
    const host = mountWithArgs(detail.query, '1');
    detail.calls[0].resolve({ id: '1', title: 'old' });
    await settled();
    const save = queuedMutation(rename);
    const { ref } = mountMutation(save.mutation);
    const gyro = getGyro();
    const evictFirst = () => {
      gyro.setQueryData(detail.query, '2', { id: '2', title: 'two' });
      gyro.setQueryData(detail.query, '3', { id: '3', title: 'three' });
      expect(gyro.getQueryData(detail.query, '1')).toBeUndefined();
    };

    ref.mutate({ id: '1', title: 'new' });
    host.setArgs(SKIP);
    evictFirst();
    save.calls[0].resolve('saved');
    await settled();
    expect(gyro.getQueryData(detail.query, '1')).toBeUndefined();
    expect(detail.handler).toHaveBeenCalledTimes(1);

    ref.mutate({ id: '1', title: 'newer' });
    host.setArgs('1');
    detail.calls[1].resolve({ id: '1', title: 'server' });
    await settled();
    expect(host.ref.data()?.title).toBe('newer');
    save.calls[1].reject(new Error('rejected'));
    await settled();
    expect(host.ref.data()?.title).toBe('server');
    expect(detail.handler).toHaveBeenCalledTimes(3);
  });
});

describe('defineMutation optimistic — getQueryData', () => {
  it('includes pending changes inside the hook, its own among them, and server data only everywhere else', async () => {
    const read: Record<string, unknown> = {};
    const list = queuedQuery<string[]>();
    let controls: ChannelControls<string> | undefined;
    const channel = defineChannel<string>({
      connect: (opened) => {
        controls = opened;
      },
      onEvent: (_event, ctx) => {
        read['channel'] = ctx.getQueryData(list.query);
      },
    });
    TestBed.configureTestingModule({ providers: [provideGyro({ channels: [channel] })] });
    const { ref } = mountQuery(list.query);
    list.calls[0].resolve(['a']);
    await settled();
    mountMutation(appending(list.query, 'earlier mutation').mutation).ref.mutate();
    const unknown = queuedQuery<string[]>();
    const save = queuedMutation((_args, ctx) => {
      read['before'] = ctx.getQueryData(list.query);
      ctx.update(list.query, (data) => [...data, 'own']);
      read['after'] = ctx.getQueryData(list.query);
      read['not cached'] = ctx.getQueryData(unknown.query);
    });

    mountMutation(save.mutation).ref.mutate();
    controls?.emit('read');

    expect(read).toEqual({
      before: ['a', 'earlier mutation'],
      after: ['a', 'earlier mutation', 'own'],
      'not cached': undefined,
      channel: ['a'],
    });
    expect(getGyro().getQueryData(list.query)).toEqual(['a']);
    expect(ref.data()).toEqual(['a', 'earlier mutation', 'own']);
    expect(unknown.handler).not.toHaveBeenCalled();
  });
});

describe('defineMutation optimistic — errors', () => {
  const bug = new Error('bug in the hook');

  it.each<{
    name: string;
    fail: (
      ctx: OptimisticContext,
      query: ReturnType<typeof queuedQuery<string[]>>['query'],
    ) => void;
  }>([
    {
      name: 'the hook',
      fail: () => {
        throw bug;
      },
    },
    {
      name: 'an update function',
      fail: (ctx, query) =>
        ctx.update(query, () => {
          throw bug;
        }),
    },
  ])(
    'puts an error thrown by $name on the ref, sends no request and changes no data, not even with earlier updates',
    async ({ fail }) => {
      const list = await mountLoadedList(['a']);
      const loading = queuedQuery<string[]>();
      const loadingHost = mountQuery(loading.query);
      const other = appending(list.query, 'other mutation');
      mountMutation(other.mutation).ref.mutate();
      const shown = list.ref.data();
      const save = queuedMutation((_args, ctx) => {
        ctx.update(list.query, (data) => [...data, 'partial']);
        ctx.update(loading.query, (data) => [...data, 'partial']);
        fail(ctx, list.query);
      });
      const { ref } = mountMutation(save.mutation);

      const seen = await valuesDuring(
        () => list.ref.data(),
        () => ref.mutate(),
      );

      expect(ref.status()).toBe('error');
      expect(ref.error()).toBe(bug);
      expect(ref.isPending()).toBe(false);
      expect(save.handler).not.toHaveBeenCalled();
      expect(seen).toEqual([shown]);
      expect(list.handler).toHaveBeenCalledTimes(1);
      loading.calls[0].resolve(['loaded']);
      await settled();
      expect(loadingHost.ref.data()).toEqual(['loaded']);
      expect(loading.handler).toHaveBeenCalledTimes(1);

      await expect(mountMutation(save.mutation).ref.mutateAsync()).rejects.toBe(bug);
    },
  );

  it('leaves no trace of an update whose error the hook caught', async () => {
    const detail = queuedQueryByArgs<string, string>();
    const hosts = ['1', '2'].map((id) => mountWithArgs(detail.query, id));
    for (const call of detail.calls) call.resolve('old');
    await settled();
    const save = queuedMutation((_args, ctx) => {
      expect(() =>
        ctx.update(detail.query, (_data, id) => {
          if (id === '2') throw bug;
          return 'new';
        }),
      ).toThrow(bug);
    });

    mountMutation(save.mutation).ref.mutate();
    expect(hosts.map((host) => host.ref.data())).toEqual(['old', 'old']);
    save.calls[0].resolve('saved');
    await settled();

    expect(hosts.map((host) => host.ref.data())).toEqual(['old', 'old']);
    expect(detail.handler).toHaveBeenCalledTimes(2);
  });

  it("throws when the hook's update is called after the hook returned, changing nothing", async () => {
    const list = await mountLoadedList(['a']);
    let kept: OptimisticContext | undefined;
    const save = queuedMutation((_args, ctx) => {
      kept = ctx;
    });
    mountMutation(save.mutation).ref.mutate();
    const late = vi.fn(() => ['late']);

    expect(() => kept?.update(list.query, late)).toThrow(/optimistic/);

    expect(late).not.toHaveBeenCalled();
    expect(list.ref.data()).toEqual(['a']);
  });

  it('skips an update that throws only on newer data, and reports it once however often the data is read', async () => {
    const handleError = recordErrors();
    const list = await mountLoadedList(['a']);
    const save = queuedMutation((_args, ctx) => {
      ctx.update(list.query, (data) => {
        if (data.includes('newer')) throw bug;
        return [...data, 'fragile'];
      });
      ctx.update(list.query, (data) => [...data, 'sturdy']);
    });
    mountMutation(save.mutation).ref.mutate();
    expect(list.ref.data()).toEqual(['a', 'fragile', 'sturdy']);

    getGyro().setQueryData(list.query, ['newer']);
    for (let i = 0; i < 3; i++) {
      expect(list.ref.data()).toEqual(['newer', 'sturdy']);
      list.fixture.detectChanges();
      await settled();
    }
    expect(handleError).toHaveBeenCalledExactlyOnceWith(bug);
    expect(list.ref.status()).toBe('success');

    // Nor does a change on another entry run it again.
    const other = await mountLoadedList(['x']);
    mountMutation(appending(other.query, 'y').mutation).ref.mutate();
    expect(list.ref.data()).toEqual(['newer', 'sturdy']);
    await settled();
    expect(handleError).toHaveBeenCalledTimes(1);

    save.calls[0].resolve('saved');
    await settled();
    expect(list.ref.data()).toEqual(['newer', 'sturdy']);
    expect(list.handler).toHaveBeenCalledTimes(2);
    list.calls[1].resolve(['server']);
    await settled();
    expect(list.ref.data()).toEqual(['server']);
  });
});

describe('defineMutation optimistic — reset, reactive contexts and SSR', () => {
  it.each(['success', 'failure'] as const)(
    'drops pending changes for good on injectGyro().reset(), and a later %s touches nothing',
    async (outcome) => {
      const list = await mountLoadedList(['a'], [tasksTag()]);
      const save = queuedMutation(
        (_args, ctx) => ctx.update(list.query, (data) => [...data, 'pending']),
        [tasksTag()],
      );
      const { ref } = mountMutation(save.mutation);
      ref.mutate();

      getGyro().reset();
      expect(list.ref.data()).toBeUndefined();
      const fresh = mountQuery(list.query);
      list.calls[1].resolve(['new session']);
      await settled();
      expect(fresh.ref.data()).toEqual(['new session']);

      // A mutation of the new session, while the old one is still unsettled.
      ref.mutate();
      expect(fresh.ref.data()).toEqual(['new session', 'pending']);
      if (outcome === 'success') save.calls[0].resolve('late');
      else save.calls[0].reject(new Error('late'));
      await settled();
      expect(fresh.ref.data()).toEqual(['new session', 'pending']);
      expect(list.handler).toHaveBeenCalledTimes(2);

      save.calls[1].reject(new Error('rejected'));
      await settled();
      expect(fresh.ref.data()).toEqual(['new session']);
      expect(list.handler).toHaveBeenCalledTimes(3);
    },
  );

  it('keeps nothing from a hook that resets the cache itself', async () => {
    const list = await mountLoadedList(['a']);
    const gyro = getGyro();
    const save = queuedMutation((_args, ctx) => {
      gyro.reset();
      ctx.update(list.query, (data) => [...data, 'after reset']);
    });
    const { ref } = mountMutation(save.mutation);
    ref.mutate();
    await settled();
    expect(ref.status()).toBe('error');
    expect(save.handler).not.toHaveBeenCalled();

    gyro.setQueryData(list.query, ['new session']);

    expect(mountQuery(list.query).ref.data()).toEqual(['new session']);
  });

  it('tracks nothing for an effect that mutates, and runs each update free of signal rules', async () => {
    const list = await mountLoadedList(['a']);
    const suffix = signal('b');
    const updateRuns = signal(0);
    const save = queuedMutation((_args, ctx) => {
      ctx.getQueryData(list.query);
      const read = suffix();
      ctx.update(list.query, (data) => {
        updateRuns.update((n) => n + 1);
        return [...data, read + suffix()];
      });
    });
    const { ref } = mountMutation(save.mutation);
    const runs = vi.fn();
    TestBed.runInInjectionContext(() =>
      effect(() => {
        runs();
        ref.mutate();
      }),
    );
    TestBed.tick();
    expect(list.ref.data()).toEqual(['a', 'bb']);

    suffix.set('c');
    getGyro().setQueryData(list.query, ['newer']);
    TestBed.tick();

    expect(runs).toHaveBeenCalledTimes(1);
    expect(list.ref.data()).toEqual(['newer', 'bc']);
    expect(updateRuns()).toBeGreaterThan(0);
  });

  it('never runs the hook on the server platform', () => {
    TestBed.configureTestingModule({ providers: [{ provide: PLATFORM_ID, useValue: 'server' }] });
    const list = queuedQuery<string[]>();
    const { ref } = mountQuery(list.query);
    getGyro().setQueryData(list.query, ['seeded']);
    const save = appending(list.query, 'pending');

    mountMutation(save.mutation).ref.mutate();

    expect(ref.data()).toEqual(['seeded']);
    expect(save.handler).not.toHaveBeenCalled();
  });
});
