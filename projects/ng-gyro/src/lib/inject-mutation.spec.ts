import { Component, inject, Injectable, PLATFORM_ID, type Signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { type } from 'arktype';
import { injectGyro } from './inject-gyro';
import { injectMutation } from './inject-mutation';
import {
  defineMutation,
  type MutationDefinition,
  type MutationRef,
  type MutationStatus,
} from './mutation';
import { SchemaValidationError } from './schema-validation';
import {
  controlledSubscribable,
  deferred,
  mountQuery,
  queuedQuery,
  syncSubscribable,
} from './spec-helpers';
import type { StandardSchemaV1 } from './standard-schema';
import { defineTag, invalidationOnly } from './tag';

interface Task {
  id: string;
  title: string;
  status: 'open' | 'done';
}

interface UpdateTaskInput {
  id: string;
  title: string;
}

/** Mounts a host component holding `injectMutation(def)`, returning its fixture and ref. */
function mountMutation<TArgs, TData>(def: MutationDefinition<TArgs, TData>) {
  @Component({ selector: 'lib-mutation-host', template: '' })
  class Host {
    readonly mutation = injectMutation(def);
  }
  const fixture = TestBed.createComponent(Host);
  fixture.detectChanges();
  return { fixture, ref: fixture.componentInstance.mutation };
}

/** Captures the four state signals of a `MutationRef` for concise assertions. */
function snapshot<TArgs, TData>(ref: MutationRef<TArgs, TData>) {
  return {
    isPending: ref.isPending(),
    lastResult: ref.lastResult(),
    error: ref.error(),
    status: ref.status(),
  };
}

/** A root service a Setup Factory injects, counting instantiations per root injector. */
@Injectable({ providedIn: 'root' })
class TaskWriter {
  writes = 0;
  async rename(input: UpdateTaskInput): Promise<Task> {
    this.writes++;
    return { id: input.id, title: input.title, status: 'open' };
  }
}

describe('defineMutation', () => {
  const tasksTag = defineTag('tasks');
  const taskByIdTag = defineTag((id: string) => `task:${id}`);

  it('infers a zero-arg mutation and its result from the handler, including when ctx is used with an untyped first parameter', () => {
    const ping = defineMutation({ handler: async () => 'pong' });
    const pingWithCtx = defineMutation({
      handler: async (_args, { signal }) => !signal.aborted,
    });

    expectTypeOf(ping).toEqualTypeOf<MutationDefinition<void, string>>();
    expectTypeOf(pingWithCtx).toEqualTypeOf<MutationDefinition<void, boolean>>();
  });

  it('infers args and result types and types invalidates against them', () => {
    const update = defineMutation({
      handler: async (input: UpdateTaskInput, { signal }): Promise<Task> => ({
        id: input.id,
        title: signal.aborted ? '' : input.title,
        status: 'open',
      }),
      invalidates: (input, result) => [tasksTag(), taskByIdTag(input.id), taskByIdTag(result.id)],
    });

    expectTypeOf(update).toEqualTypeOf<MutationDefinition<UpdateTaskInput, Task>>();

    defineMutation({
      handler: async (input: UpdateTaskInput) => ({ id: input.id }),
      // @ts-expect-error invalidates args must match the handler's args
      invalidates: (input: number) => [taskByIdTag(String(input))],
    });

    defineMutation({
      handler: async (input: UpdateTaskInput) => ({ id: input.id }),
      // @ts-expect-error invalidates result must match the handler's result
      invalidates: (_input, result: number) => [taskByIdTag(String(result))],
    });
  });

  it('runs a Setup Factory lazily once per root injector on first mutation call, inside the root injection context', async () => {
    let factoryRuns = 0;
    const rename = defineMutation(() => {
      factoryRuns++;
      const writer = inject(TaskWriter);
      return {
        handler: (input: UpdateTaskInput) => writer.rename(input),
      };
    });

    const { ref } = mountMutation(rename);
    expect(factoryRuns).toBe(0);

    const first = await ref.mutateAsync({ id: '1', title: 'One' });
    const second = await ref.mutateAsync({ id: '2', title: 'Two' });

    expect(factoryRuns).toBe(1);
    expect(first.title).toBe('One');
    expect(second.title).toBe('Two');
    expect(TestBed.inject(TaskWriter).writes).toBe(2);
  });

  it('validates the result through an optional Standard Schema (sync and async), inferring the validated output type', async () => {
    const TaskSchema = type({ id: 'string', title: 'string', status: "'open' | 'done'" });
    const rename = defineMutation({
      handler: async (input: UpdateTaskInput): Promise<unknown> => ({
        id: input.id,
        title: input.title,
        status: 'open',
      }),
      schema: TaskSchema,
      invalidates: (input, result) => {
        expectTypeOf(input).toEqualTypeOf<UpdateTaskInput>();
        expectTypeOf(result).toEqualTypeOf<Task>();
        return [taskByIdTag(result.id)];
      },
    });

    expectTypeOf(rename).toEqualTypeOf<MutationDefinition<UpdateTaskInput, Task>>();

    const asyncSchema: StandardSchemaV1<unknown, { normalized: string }> = {
      '~standard': {
        version: 1,
        vendor: 'test',
        validate: async (value) => ({ value: { normalized: String(value).toUpperCase() } }),
      },
    };
    const normalize = defineMutation({
      handler: async (value: string): Promise<unknown> => value,
      schema: asyncSchema,
    });
    expectTypeOf(normalize).toEqualTypeOf<MutationDefinition<string, { normalized: string }>>();

    const renameHost = mountMutation(rename);
    const task = await renameHost.ref.mutateAsync({ id: '1', title: 'Valid' });
    expect(task).toEqual({ id: '1', title: 'Valid', status: 'open' });

    const normHost = mountMutation(normalize);
    const normalized = await normHost.ref.mutateAsync('hello');
    expect(normalized).toEqual({ normalized: 'HELLO' });
  });

  it('fails with SchemaValidationError carrying schema issues when the result fails validation', async () => {
    const TaskSchema = type({ id: 'string', title: 'string', status: "'open' | 'done'" });
    const broken = defineMutation({
      handler: async (): Promise<unknown> => ({ id: 42, title: 'Bad' }),
      schema: TaskSchema,
    });

    const { ref } = mountMutation(broken);
    let caught: unknown;
    try {
      await ref.mutateAsync();
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(SchemaValidationError);
    if (caught instanceof SchemaValidationError) {
      expect(caught.issues.length).toBeGreaterThan(0);
    }
    expect(ref.status()).toBe('error');
    expect(ref.error()).toBe(caught);
    expect(ref.isPending()).toBe(false);
  });
});

describe('injectMutation', () => {
  it('starts idle with empty read-only signals and exposes typed mutate/mutateAsync overloads', () => {
    const zeroArg = defineMutation({ handler: async () => 123 });
    const withArgs = defineMutation({ handler: async (id: string) => ({ id }) });

    const zero = mountMutation(zeroArg);
    const typed = mountMutation(withArgs);

    expect(snapshot(zero.ref)).toEqual({
      isPending: false,
      lastResult: undefined,
      error: undefined,
      status: 'idle',
    });
    expectTypeOf(zero.ref.isPending).toEqualTypeOf<Signal<boolean>>();
    expectTypeOf(zero.ref.lastResult).toEqualTypeOf<Signal<number | undefined>>();
    expectTypeOf(zero.ref.error).toEqualTypeOf<Signal<unknown>>();
    expectTypeOf(zero.ref.status).toEqualTypeOf<Signal<MutationStatus>>();
    expectTypeOf(zero.ref.mutate).toEqualTypeOf<() => void>();
    expectTypeOf(zero.ref.mutateAsync).toEqualTypeOf<() => Promise<number>>();
    expectTypeOf(typed.ref.mutate).toEqualTypeOf<(args: string) => void>();
    expectTypeOf(typed.ref.mutateAsync).toEqualTypeOf<(args: string) => Promise<{ id: string }>>();
  });

  it('updates signals through pending to success on mutate and mutateAsync, passing args and an AbortSignal in ctx', async () => {
    const calls: ReturnType<typeof deferred<Task>>[] = [];
    const receivedSignals: AbortSignal[] = [];
    const handler = vi.fn((input: UpdateTaskInput, ctx: { signal: AbortSignal }) => {
      const call = deferred<Task>();
      calls.push(call);
      receivedSignals.push(ctx.signal);
      return call.promise;
    });
    const update = defineMutation({ handler });
    const { ref } = mountMutation(update);

    ref.mutate({ id: '1', title: 'First' });
    expect(handler).toHaveBeenCalledTimes(1);
    expect(receivedSignals[0]).toBeInstanceOf(AbortSignal);
    expect(receivedSignals[0].aborted).toBe(false);
    expect(snapshot(ref)).toEqual({
      isPending: true,
      lastResult: undefined,
      error: undefined,
      status: 'pending',
    });

    const firstTask: Task = { id: '1', title: 'First', status: 'open' };
    calls[0].resolve(firstTask);
    await vi.waitFor(() => expect(ref.status()).toBe('success'));
    expect(snapshot(ref)).toEqual({
      isPending: false,
      lastResult: firstTask,
      error: undefined,
      status: 'success',
    });

    const promise = ref.mutateAsync({ id: '2', title: 'Second' });
    expect(ref.isPending()).toBe(true);
    expect(ref.status()).toBe('pending');

    const secondTask: Task = { id: '2', title: 'Second', status: 'done' };
    calls[1].resolve(secondTask);
    const resolved = await promise;
    expect(resolved).toEqual(secondTask);
    expect(snapshot(ref)).toEqual({
      isPending: false,
      lastResult: secondTask,
      error: undefined,
      status: 'success',
    });
  });

  it('captures handler errors on the ref in fire-and-forget mutate without producing an unhandled promise rejection', async () => {
    const unhandled = vi.fn();
    window.addEventListener('unhandledrejection', unhandled);
    try {
      const failure = new Error('write failed');
      const failing = defineMutation({
        handler: async () => {
          throw failure;
        },
      });
      const { ref } = mountMutation(failing);

      ref.mutate();
      await vi.waitFor(() => expect(ref.status()).toBe('error'));
      // Flush a macrotask so jsdom/Node would report any unhandled rejection.
      await new Promise((done) => setTimeout(done));

      expect(ref.error()).toBe(failure);
      expect(ref.isPending()).toBe(false);
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener('unhandledrejection', unhandled);
    }
  });

  it('rejects mutateAsync with the handler error while also capturing it on the ref', async () => {
    const failure = new Error('boom');
    const failing = defineMutation({
      handler: async () => {
        throw failure;
      },
    });
    const { ref } = mountMutation(failing);

    await expect(ref.mutateAsync()).rejects.toBe(failure);
    expect(snapshot(ref)).toEqual({
      isPending: false,
      lastResult: undefined,
      error: failure,
      status: 'error',
    });
  });

  it('clears ref state back to idle on ref.reset()', async () => {
    const ok = defineMutation({ handler: async () => 'done' });
    const { ref } = mountMutation(ok);

    await ref.mutateAsync();
    expect(ref.status()).toBe('success');
    expect(ref.lastResult()).toBe('done');

    ref.reset();
    expect(snapshot(ref)).toEqual({
      isPending: false,
      lastResult: undefined,
      error: undefined,
      status: 'idle',
    });
  });
});

describe('injectMutation — tag invalidation', () => {
  const tasksTag = defineTag('tasks');
  const taskByIdTag = defineTag((id: string) => `task:${id}`);
  const unrelatedTag = defineTag('unrelated');

  it('invalidates Typed Tags on success, from a list or a resolver, refetching a join that carries one as invalidation only', async () => {
    const allTag = defineTag<Task[]>('typed-tasks');
    const byIdTag = defineTag<Task, [id: string]>((id) => `typed-task:${id}`);
    const list = queuedQuery<Task[]>([allTag()]);
    const joined = queuedQuery<{ task: Task }>([invalidationOnly(byIdTag('1'))]);
    const refs = [mountQuery(list.query).ref, mountQuery(joined.query).ref];
    const task: Task = { id: '1', title: 'v1', status: 'open' };
    list.calls[0].resolve([task]);
    joined.calls[0].resolve({ task });
    await vi.waitFor(() => expect(refs.map((ref) => ref.isFetching())).toEqual([false, false]));
    const byList = defineMutation({ handler: async () => 'ok', invalidates: [allTag()] });
    const byResolver = defineMutation({
      handler: async (id: string) => id,
      invalidates: (id) => [tasksTag(), byIdTag(id)],
    });

    await mountMutation(byList).ref.mutateAsync();
    expect(refs.map((ref) => ref.isFetching())).toEqual([true, false]);
    await mountMutation(byResolver).ref.mutateAsync('1');
    expect(refs.map((ref) => ref.isFetching())).toEqual([true, true]);
  });

  it('invalidates a static list of tags on success, refreshing subscribed queries and marking unsubscribed ones stale', async () => {
    const list = queuedQuery<Task[]>([tasksTag()]);
    const offscreen = queuedQuery<Task[]>([tasksTag()]);
    const other = queuedQuery<string>([unrelatedTag()]);

    const listHost = mountQuery(list.query);
    const offscreenHost = mountQuery(offscreen.query);
    const otherHost = mountQuery(other.query);

    list.calls[0].resolve([{ id: '1', title: 'v1', status: 'open' }]);
    offscreen.calls[0].resolve([{ id: '1', title: 'v1', status: 'open' }]);
    other.calls[0].resolve('untouched');
    await vi.waitFor(() => expect(listHost.ref.status()).toBe('success'));
    await vi.waitFor(() => expect(offscreenHost.ref.status()).toBe('success'));
    await vi.waitFor(() => expect(otherHost.ref.status()).toBe('success'));
    offscreenHost.fixture.destroy();

    const save = defineMutation({
      handler: async () => ({ saved: true }),
      invalidates: [tasksTag()],
    });
    const { ref } = mountMutation(save);

    await ref.mutateAsync();

    expect(list.handler).toHaveBeenCalledTimes(2);
    expect(offscreen.handler).toHaveBeenCalledTimes(1);
    expect(other.handler).toHaveBeenCalledTimes(1);

    // Next mount of the unsubscribed query refetches because it was marked stale.
    const remounted = mountQuery(offscreen.query);
    expect(offscreen.handler).toHaveBeenCalledTimes(2);
    expect(remounted.ref.isFetching()).toBe(true);
  });

  it('invalidates tags returned by an (args, result) => Tag[] function on success', async () => {
    const list = queuedQuery<Task[]>([tasksTag()]);
    const detail1 = queuedQuery<Task>([taskByIdTag('1')]);
    const detail2 = queuedQuery<Task>([taskByIdTag('2')]);

    const listHost = mountQuery(list.query);
    const detail1Host = mountQuery(detail1.query);
    const detail2Host = mountQuery(detail2.query);

    list.calls[0].resolve([]);
    detail1.calls[0].resolve({ id: '1', title: 'v1', status: 'open' });
    detail2.calls[0].resolve({ id: '2', title: 'v1', status: 'open' });
    await vi.waitFor(() => expect(listHost.ref.status()).toBe('success'));
    await vi.waitFor(() => expect(detail1Host.ref.status()).toBe('success'));
    await vi.waitFor(() => expect(detail2Host.ref.status()).toBe('success'));

    const update = defineMutation({
      handler: async (input: UpdateTaskInput): Promise<Task> => ({
        id: input.id,
        title: input.title,
        status: 'done',
      }),
      invalidates: (input, result) => [tasksTag(), taskByIdTag(input.id), taskByIdTag(result.id)],
    });
    const { ref } = mountMutation(update);

    await ref.mutateAsync({ id: '1', title: 'Updated' });

    expect(list.handler).toHaveBeenCalledTimes(2);
    expect(detail1.handler).toHaveBeenCalledTimes(2);
    expect(detail2.handler).toHaveBeenCalledTimes(1);
  });

  it('never invalidates tags when the handler throws', async () => {
    const list = queuedQuery<Task[]>([tasksTag()]);
    const listHost = mountQuery(list.query);
    list.calls[0].resolve([]);
    await vi.waitFor(() => expect(listHost.ref.status()).toBe('success'));

    const invalidates = vi.fn(() => [tasksTag()]);
    const failing = defineMutation({
      handler: async () => {
        throw new Error('server rejected');
      },
      invalidates,
    });
    const { ref } = mountMutation(failing);

    await expect(ref.mutateAsync()).rejects.toThrow('server rejected');
    expect(invalidates).not.toHaveBeenCalled();
    expect(list.handler).toHaveBeenCalledTimes(1);
  });

  it('never invalidates tags when result schema validation fails', async () => {
    const list = queuedQuery<Task[]>([tasksTag()]);
    const listHost = mountQuery(list.query);
    list.calls[0].resolve([]);
    await vi.waitFor(() => expect(listHost.ref.status()).toBe('success'));

    const TaskSchema = type({ id: 'string', title: 'string', status: "'open' | 'done'" });
    const invalidates = vi.fn(() => [tasksTag()]);
    const invalidResult = defineMutation({
      handler: async (): Promise<unknown> => ({ bad: true }),
      schema: TaskSchema,
      invalidates,
    });
    const { ref } = mountMutation(invalidResult);

    await expect(ref.mutateAsync()).rejects.toBeInstanceOf(SchemaValidationError);
    expect(invalidates).not.toHaveBeenCalled();
    expect(list.handler).toHaveBeenCalledTimes(1);
  });

  it('settles isPending and mutateAsync as soon as the handler and schema succeed, without waiting for invalidated queries to finish refetching', async () => {
    const list = queuedQuery<Task[]>([tasksTag()]);
    const listHost = mountQuery(list.query);
    list.calls[0].resolve([{ id: '1', title: 'v1', status: 'open' }]);
    await vi.waitFor(() => expect(listHost.ref.status()).toBe('success'));

    const save = defineMutation({
      handler: async () => ({ id: '1', title: 'v2', status: 'done' as const }),
      invalidates: [tasksTag()],
    });
    const { ref } = mountMutation(save);

    const result = await ref.mutateAsync();

    expect(result.title).toBe('v2');
    expect(ref.isPending()).toBe(false);
    expect(ref.status()).toBe('success');
    // The invalidated query is still mid-refetch; the mutation did not wait for it.
    expect(list.handler).toHaveBeenCalledTimes(2);
    expect(listHost.ref.isFetching()).toBe(true);
  });
});

describe('injectMutation — concurrency and ref reset', () => {
  it('runs overlapping calls concurrently, reflects only the latest-started call in lastResult/error/status, and keeps isPending true until every in-flight call settles', async () => {
    const calls: ReturnType<typeof deferred<string>>[] = [];
    const handler = vi.fn((label: string) => {
      const call = deferred<string>();
      calls.push(call);
      return call.promise.then(() => `result:${label}`);
    });
    const run = defineMutation({ handler });
    const { ref } = mountMutation(run);

    const p1 = ref.mutateAsync('first');
    const p2 = ref.mutateAsync('second');

    expect(handler).toHaveBeenCalledTimes(2);
    expect(ref.isPending()).toBe(true);
    expect(ref.status()).toBe('pending');

    // Second (latest-started) settles first.
    calls[1].resolve('ok');
    expect(await p2).toBe('result:second');
    expect(ref.lastResult()).toBe('result:second');
    expect(ref.status()).toBe('success');
    expect(ref.error()).toBeUndefined();
    expect(ref.isPending()).toBe(true);

    // First (older) settles later and must NOT overwrite lastResult/status, but finishes isPending.
    calls[0].resolve('ok');
    expect(await p1).toBe('result:first');
    expect(ref.lastResult()).toBe('result:second');
    expect(ref.status()).toBe('success');
    expect(ref.isPending()).toBe(false);
  });

  it('ignores an older slow failure after a newer call succeeds and ignores an older slow success after a newer call fails', async () => {
    const calls: ReturnType<typeof deferred<string>>[] = [];
    const run = defineMutation({
      handler: () => {
        const call = deferred<string>();
        calls.push(call);
        return call.promise;
      },
    });
    const { ref } = mountMutation(run);

    // Scenario A: older fails after newer succeeds.
    const p1 = ref.mutateAsync();
    const p2 = ref.mutateAsync();
    calls[1].resolve('newer-ok');
    await p2;
    expect(ref.status()).toBe('success');
    expect(ref.lastResult()).toBe('newer-ok');

    calls[0].reject(new Error('older-boom'));
    await expect(p1).rejects.toThrow('older-boom');
    expect(ref.status()).toBe('success');
    expect(ref.lastResult()).toBe('newer-ok');
    expect(ref.error()).toBeUndefined();
    expect(ref.isPending()).toBe(false);

    // Scenario B: older succeeds after newer fails.
    const p3 = ref.mutateAsync();
    const p4 = ref.mutateAsync();
    const newerErr = new Error('newer-boom');
    calls[3].reject(newerErr);
    await expect(p4).rejects.toBe(newerErr);
    expect(ref.status()).toBe('error');
    expect(ref.error()).toBe(newerErr);
    expect(ref.isPending()).toBe(true);

    calls[2].resolve('older-ok');
    await p3;
    expect(ref.status()).toBe('error');
    expect(ref.error()).toBe(newerErr);
    expect(ref.lastResult()).toBe('newer-ok');
    expect(ref.isPending()).toBe(false);
  });

  it('prevents earlier in-flight settlements from overwriting cleared state after ref.reset()', async () => {
    const calls: ReturnType<typeof deferred<string>>[] = [];
    const run = defineMutation({
      handler: () => {
        const call = deferred<string>();
        calls.push(call);
        return call.promise;
      },
    });
    const { ref } = mountMutation(run);

    const p1 = ref.mutateAsync();
    const p2 = ref.mutateAsync();

    ref.reset();
    expect(ref.status()).toBe('idle');
    expect(ref.lastResult()).toBeUndefined();
    expect(ref.error()).toBeUndefined();

    calls[0].resolve('stale-success');
    calls[1].reject(new Error('stale-error'));
    await p1;
    await expect(p2).rejects.toThrow('stale-error');

    expect(snapshot(ref)).toEqual({
      isPending: false,
      lastResult: undefined,
      error: undefined,
      status: 'idle',
    });
  });
});

describe('injectMutation — lifecycle and reset', () => {
  const tasksTag = defineTag('tasks');

  it('does not abort an in-flight mutation when the host component is destroyed, letting it complete and invalidate tags on success', async () => {
    const list = queuedQuery<Task[]>([tasksTag()]);
    const listHost = mountQuery(list.query);
    list.calls[0].resolve([{ id: '1', title: 'v1', status: 'open' }]);
    await vi.waitFor(() => expect(listHost.ref.status()).toBe('success'));

    const call = deferred<string>();
    let capturedSignal: AbortSignal | undefined;
    const save = defineMutation({
      handler: (_args, { signal }) => {
        capturedSignal = signal;
        return call.promise;
      },
      invalidates: [tasksTag()],
    });

    const host = mountMutation(save);
    const promise = host.ref.mutateAsync();
    host.fixture.destroy();

    expect(capturedSignal?.aborted).toBe(false);

    call.resolve('saved-after-destroy');
    expect(await promise).toBe('saved-after-destroy');
    expect(list.handler).toHaveBeenCalledTimes(2);
    expect(listHost.ref.isFetching()).toBe(true);
  });

  it('aborts in-flight mutations via ctx.signal when injectGyro().reset() is called', async () => {
    const call = deferred<string>();
    let capturedSignal: AbortSignal | undefined;
    const save = defineMutation({
      handler: (_args, { signal }) => {
        capturedSignal = signal;
        return call.promise;
      },
    });
    const { ref } = mountMutation(save);
    const gyro = TestBed.runInInjectionContext(() => injectGyro());

    const promise = ref.mutateAsync();
    expect(capturedSignal?.aborted).toBe(false);

    gyro.reset();
    expect(capturedSignal?.aborted).toBe(true);

    call.resolve('late');
    await promise;
  });

  it('suppresses tag invalidation when a mutation that started before injectGyro().reset() resolves afterwards', async () => {
    const list = queuedQuery<Task[]>([tasksTag()]);
    const call = deferred<string>();
    const invalidates = vi.fn(() => [tasksTag()]);
    const save = defineMutation({
      handler: () => call.promise,
      invalidates,
    });

    const { ref } = mountMutation(save);
    const gyro = TestBed.runInInjectionContext(() => injectGyro());

    // Start the mutation before reset.
    const promise = ref.mutateAsync();

    // Reset clears cache and advances epoch.
    gyro.reset();

    // A post-reset query mounts and settles in the new session.
    const freshList = mountQuery(list.query);
    list.calls[0].resolve([{ id: '1', title: 'new-session', status: 'open' }]);
    await vi.waitFor(() => expect(freshList.ref.status()).toBe('success'));
    expect(list.handler).toHaveBeenCalledTimes(1);

    // Pre-reset mutation resolves late: must NOT invalidate the post-reset cache.
    call.resolve('pre-reset-done');
    await promise;

    expect(invalidates).not.toHaveBeenCalled();
    expect(list.handler).toHaveBeenCalledTimes(1);
    expect(freshList.ref.isFetching()).toBe(false);
  });
});

describe('injectMutation — isolation and SSR', () => {
  const tasksTag = defineTag('tasks');

  it('isolates mutation Setup Factory state and tag invalidation per root injector', async () => {
    let factoryRuns = 0;
    const rename = defineMutation(() => {
      factoryRuns++;
      const writer = inject(TaskWriter);
      return {
        handler: (input: UpdateTaskInput) => writer.rename(input),
        invalidates: [tasksTag()],
      };
    });
    const list = queuedQuery<Task[]>([tasksTag()]);

    // Root injector 1.
    const list1 = mountQuery(list.query);
    list.calls[0].resolve([]);
    await vi.waitFor(() => expect(list1.ref.status()).toBe('success'));
    const mut1 = mountMutation(rename);
    await mut1.ref.mutateAsync({ id: '1', title: 'A' });
    expect(factoryRuns).toBe(1);
    expect(list.handler).toHaveBeenCalledTimes(2);

    // Root injector 2.
    TestBed.resetTestingModule();
    const list2 = mountQuery(list.query);
    list.calls[2].resolve([]);
    await vi.waitFor(() => expect(list2.ref.status()).toBe('success'));
    const mut2 = mountMutation(rename);
    await mut2.ref.mutateAsync({ id: '2', title: 'B' });

    expect(factoryRuns).toBe(2);
    expect(TestBed.inject(TaskWriter).writes).toBe(1);
    expect(list.handler).toHaveBeenCalledTimes(4);
  });

  it('is SSR-safe: stays idle and never invokes the handler on the server platform', async () => {
    TestBed.configureTestingModule({ providers: [{ provide: PLATFORM_ID, useValue: 'server' }] });
    const handler = vi.fn(async () => 'never');
    const save = defineMutation({ handler });

    const { fixture, ref } = mountMutation(save);
    ref.mutate();
    await fixture.whenStable();

    expect(handler).not.toHaveBeenCalled();
    expect(snapshot(ref)).toEqual({
      isPending: false,
      lastResult: undefined,
      error: undefined,
      status: 'idle',
    });
  });
});

describe('injectMutation — Subscribable handlers', () => {
  const tasksTag = defineTag('tasks');
  const taskByIdTag = defineTag((id: string) => `task:${id}`);

  it('infers args, result, invalidates, and schema output type from a Subscribable handler', () => {
    const TaskSchema = type({ id: 'string', title: 'string', status: "'open' | 'done'" });
    const taskSub = controlledSubscribable<Task>().subscribable;
    const unknownSub = controlledSubscribable<unknown>().subscribable;

    const update = defineMutation({
      handler: (_input: UpdateTaskInput) => taskSub,
      invalidates: (input, result) => [tasksTag(), taskByIdTag(input.id), taskByIdTag(result.id)],
    });
    const validated = defineMutation({
      handler: (_input: UpdateTaskInput) => unknownSub,
      invalidates: (_input, result) => [taskByIdTag(result.id)],
      schema: TaskSchema,
    });

    expectTypeOf(update).toEqualTypeOf<MutationDefinition<UpdateTaskInput, Task>>();
    expectTypeOf(validated).toEqualTypeOf<
      MutationDefinition<UpdateTaskInput, typeof TaskSchema.infer>
    >();
  });

  it('resolves on first next, unsubscribes immediately (async and sync), validates schema, and invalidates tags', async () => {
    const TaskSchema = type({ id: 'string', title: 'string', status: "'open' | 'done'" });
    const list = queuedQuery<Task[]>([tasksTag()]);
    const listHost = mountQuery(list.query);
    list.calls[0].resolve([]);
    await vi.waitFor(() => expect(listHost.ref.status()).toBe('success'));

    const ctrl = controlledSubscribable<unknown>();
    const update = defineMutation({
      handler: (_input: UpdateTaskInput) => ctrl.subscribable,
      invalidates: [tasksTag()],
      schema: TaskSchema,
    });
    const { ref } = mountMutation(update);

    const promise = ref.mutateAsync({ id: '1', title: 'Renamed' });
    expect(ref.isPending()).toBe(true);

    const saved: Task = { id: '1', title: 'Renamed', status: 'done' };
    ctrl.next(saved);
    const result = await promise;
    expect(result).toEqual(saved);
    expect(ctrl.unsubscribe).toHaveBeenCalledTimes(1);
    expect(list.handler).toHaveBeenCalledTimes(2);

    // Synchronous emission inside subscribe() also resolves and unsubscribes cleanly.
    const sync = syncSubscribable(saved);
    const syncSave = defineMutation({ handler: () => sync.subscribable });
    const syncHost = mountMutation(syncSave);
    await expect(syncHost.ref.mutateAsync()).resolves.toEqual(saved);
    expect(sync.unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('rejects with Error on empty completion, propagates exact error on error emission, and skips invalidation', async () => {
    const invalidates = vi.fn(() => [tasksTag()]);
    const emptyCtrl = controlledSubscribable<Task>();
    const emptyMut = defineMutation({ handler: () => emptyCtrl.subscribable, invalidates });
    const { ref: emptyRef } = mountMutation(emptyMut);

    const emptyPromise = emptyRef.mutateAsync();
    emptyCtrl.complete();
    await expect(emptyPromise).rejects.toBeInstanceOf(Error);
    expect(invalidates).not.toHaveBeenCalled();

    const errCtrl = controlledSubscribable<Task>();
    const errMut = defineMutation({ handler: () => errCtrl.subscribable, invalidates });
    const { ref: errRef } = mountMutation(errMut);
    const httpError = { status: 422, detail: 'Invalid' };

    const errPromise = errRef.mutateAsync();
    errCtrl.error(httpError);
    await expect(errPromise).rejects.toBe(httpError);
    expect(errRef.error()).toBe(httpError);
    expect(invalidates).not.toHaveBeenCalled();
  });

  it('unsubscribes an in-flight Subscribable on reset() and skips subscribe() when already aborted', async () => {
    const gyro = TestBed.runInInjectionContext(() => injectGyro());

    const inFlight = controlledSubscribable<Task>();
    const save = defineMutation({ handler: () => inFlight.subscribable });
    const { ref } = mountMutation(save);

    const pending = ref.mutateAsync();
    expect(inFlight.subscribe).toHaveBeenCalledTimes(1);

    gyro.reset();
    expect(inFlight.unsubscribe).toHaveBeenCalledTimes(1);
    await expect(pending).rejects.toThrow();

    const abortedCtrl = controlledSubscribable<Task>();
    const abortedSave = defineMutation({
      handler: () => {
        gyro.reset();
        return abortedCtrl.subscribable;
      },
    });
    const abortedHost = mountMutation(abortedSave);
    await expect(abortedHost.ref.mutateAsync()).rejects.toThrow();
    expect(abortedCtrl.subscribe).not.toHaveBeenCalled();
  });
});
