import { Component, inject, Injectable, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { type } from 'arktype';
import {
  defineAction,
  defineMutation,
  definePaginatedQuery,
  defineQuery,
  defineTag,
  injectAction,
  injectGyro,
  injectMutation,
  injectPaginatedQuery,
  injectQuery,
  SKIP,
} from 'ng-gyro';
import {
  GyroTestingController,
  provideGyroTesting,
  stub,
  stubError,
  type GyroStub,
  type MatchPredicate,
  type PaginatedTestCall,
  type TestCall,
} from '../public-api';

interface Item {
  readonly id: string;
  readonly name: string;
}

const itemTags = {
  all: defineTag('items'),
  byId: defineTag((id: string) => `item:${id}`),
};

describe('provideGyroTesting & GyroTestingController', () => {
  it('intercepts injectQuery, injectMutation, and injectAction without running real handlers', async () => {
    const queryHandler = vi.fn(async () => {
      throw new Error('real query handler must not run');
    });
    const mutationHandler = vi.fn(async (_args: { id: string; name: string }) => {
      throw new Error('real mutation handler must not run');
    });
    const actionHandler = vi.fn(async () => {
      throw new Error('real action handler must not run');
    });

    const list = defineQuery({ handler: (): Promise<Item[]> => queryHandler() });
    const rename = defineMutation({
      handler: (args: { id: string; name: string }): Promise<Item> => mutationHandler(args),
    });
    const exportAll = defineAction({ handler: (): Promise<number> => actionHandler() });

    TestBed.configureTestingModule({ providers: [provideGyroTesting()] });
    const controller = TestBed.inject(GyroTestingController);

    @Component({ selector: 'lib-intercept-host', template: '' })
    class Host {
      readonly items = injectQuery(list);
      readonly rename = injectMutation(rename);
      readonly exportAll = injectAction(exportAll);
    }

    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const { items, rename: renameRef, exportAll: exportRef } = fixture.componentInstance;

    const queryCall = controller.expectOne(list);
    queryCall.flush([{ id: '1', name: 'Alpha' }]);
    await vi.waitFor(() => expect(items.data()).toEqual([{ id: '1', name: 'Alpha' }]));

    const mutPromise = renameRef.mutateAsync({ id: '1', name: 'Beta' });
    const mutCall = controller.expectOne(rename);
    expectTypeOf(mutCall).toEqualTypeOf<TestCall<{ id: string; name: string }, Item>>();
    mutCall.flush({ id: '1', name: 'Beta' });
    await expect(mutPromise).resolves.toEqual({ id: '1', name: 'Beta' });

    const actPromise = exportRef.runAsync();
    const actCall = controller.expectOne(exportAll);
    expectTypeOf(actCall).toEqualTypeOf<TestCall<void, number>>();
    actCall.flush(1);
    await expect(actPromise).resolves.toBe(1);

    expect(queryHandler).not.toHaveBeenCalled();
    expect(mutationHandler).not.toHaveBeenCalled();
    expect(actionHandler).not.toHaveBeenCalled();
    controller.verify();
  });

  it('captures unstubbed definitions as pending calls by default without falling through to real handlers', () => {
    const realHandler = vi.fn(() => Promise.resolve('real'));
    const qDef = defineQuery({ handler: () => realHandler() });
    const mDef = defineMutation({ handler: () => realHandler() });
    const aDef = defineAction({ handler: () => realHandler() });

    TestBed.configureTestingModule({ providers: [provideGyroTesting()] });
    const controller = TestBed.inject(GyroTestingController);

    @Component({ selector: 'lib-pending-host', template: '' })
    class Host {
      readonly q = injectQuery(qDef);
      readonly m = injectMutation(mDef);
      readonly a = injectAction(aDef);
    }

    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const { q, m, a } = fixture.componentInstance;

    m.mutate();
    a.run();

    expect(q.isLoading()).toBe(true);
    expect(m.isPending()).toBe(true);
    expect(a.isPending()).toBe(true);
    expect(realHandler).not.toHaveBeenCalled();
    expect(() => controller.verify()).toThrow();

    controller.expectOne(qDef);
    controller.expectOne(mDef);
    controller.expectOne(aDef);
    controller.verify();
  });

  it('matches and drains pending calls by definition reference with no matcher, canonical JSON args equality, and predicate, inferring TArgs and TData', () => {
    const zeroArg = defineQuery({ handler: (): Promise<string[]> => Promise.resolve([]) });
    const search = defineQuery({
      handler: (_args: { filter: string; page?: number; meta?: { a: number; b: number } }): Promise<Item[]> =>
        Promise.resolve([]),
    });
    const save = defineMutation({
      handler: (_args: { id: string; tag: string }): Promise<Item> =>
        Promise.resolve({ id: '', name: '' }),
    });

    TestBed.configureTestingModule({ providers: [provideGyroTesting()] });
    const controller = TestBed.inject(GyroTestingController);

    const searchArgs1 = signal<{ filter: string; page?: number; meta?: { a: number; b: number } }>({
      filter: 'open',
      page: undefined,
      meta: { a: 1, b: 2 },
    });
    const searchArgs2 = signal<{ filter: string; page?: number; meta?: { a: number; b: number } }>({
      filter: 'done',
      page: 2,
    });

    @Component({ selector: 'lib-match-host', template: '' })
    class Host {
      readonly z = injectQuery(zeroArg);
      readonly s1 = injectQuery(search, searchArgs1);
      readonly s2 = injectQuery(search, searchArgs2);
      readonly save = injectMutation(save);
    }

    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const host = fixture.componentInstance;

    host.save.mutate({ id: '1', tag: 'urgent' });
    host.save.mutate({ id: '2', tag: 'urgent' });
    host.save.mutate({ id: '3', tag: 'low' });

    // Zero-arg match without matcher
    const zCall = controller.expectOne(zeroArg);
    expectTypeOf(zCall).toEqualTypeOf<TestCall<void, string[]>>();
    expect(zCall.args).toBeUndefined();

    // Canonical JSON equality: reordered nested keys + omitted undefined field
    const s1Call = controller.expectOne(search, { meta: { b: 2, a: 1 }, filter: 'open' });
    expectTypeOf(s1Call).toEqualTypeOf<
      TestCall<{ filter: string; page?: number; meta?: { a: number; b: number } }, Item[]>
    >();
    expect(s1Call.args.filter).toBe('open');

    // Predicate matcher with inferred args
    const predicate: MatchPredicate<{ filter: string; page?: number; meta?: { a: number; b: number } }> = (
      args,
    ) => args.page === 2;
    const s2Call = controller.expectOne(search, predicate);
    expect(s2Call.args.filter).toBe('done');

    // match() drains all matching calls in FIFO order and leaves non-matching calls in queue
    const urgentCalls = controller.match(save, (args) => args.tag === 'urgent');
    expectTypeOf(urgentCalls).toEqualTypeOf<TestCall<{ id: string; tag: string }, Item>[]>();
    expect(urgentCalls.map((c) => c.args.id)).toEqual(['1', '2']);

    controller.expectNone(save, (args) => args.tag === 'urgent');
    const remaining = controller.expectOne(save);
    expect(remaining.args.id).toBe('3');

    controller.verify();
  });

  it('throws from expectOne on zero or multiple matches, from expectNone on any match, and from verify when unmatched calls remain', () => {
    const byId = defineQuery({
      handler: (_id: string): Promise<Item> => Promise.resolve({ id: '', name: '' }),
    });
    const other = defineQuery({ handler: (): Promise<string> => Promise.resolve('') });

    TestBed.configureTestingModule({ providers: [provideGyroTesting()] });
    const controller = TestBed.inject(GyroTestingController);

    // Zero matches
    expect(() => controller.expectOne(byId)).toThrow();
    controller.expectNone(byId);
    controller.verify();

    @Component({ selector: 'lib-errors-host', template: '' })
    class Host {
      readonly first = injectQuery(byId, () => '1');
      readonly second = injectQuery(byId, () => '2');
    }

    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();

    // Multiple matches — must throw without draining the queue
    expect(() => controller.expectOne(byId)).toThrow();
    expect(() => controller.expectOne(other)).toThrow();
    expect(() => controller.expectNone(byId)).toThrow();
    expect(() => controller.expectNone(byId, '1')).toThrow();
    expect(() => controller.verify()).toThrow();

    // Calls are still intact after failed assertions
    const calls = controller.match(byId);
    expect(calls.map((c) => c.args)).toEqual(['1', '2']);
    controller.verify();
  });

  it('flushes and fails overlapping calls in any order and throws if a TestCall is settled twice', async () => {
    const update = defineMutation({
      handler: (_args: { id: string; name: string }): Promise<Item> =>
        Promise.resolve({ id: '', name: '' }),
    });

    TestBed.configureTestingModule({ providers: [provideGyroTesting()] });
    const controller = TestBed.inject(GyroTestingController);

    @Component({ selector: 'lib-overlap-host', template: '' })
    class Host {
      readonly update = injectMutation(update);
    }

    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const mut = fixture.componentInstance.update;

    const first = mut.mutateAsync({ id: '1', name: 'First' });
    const second = mut.mutateAsync({ id: '1', name: 'Second' });

    const [call1, call2] = controller.match(update);
    expect(call1.args.name).toBe('First');
    expect(call2.args.name).toBe('Second');

    // Settle second before first (out of order)
    call2.flush({ id: '1', name: 'Second' });
    await expect(second).resolves.toEqual({ id: '1', name: 'Second' });
    expect(mut.lastResult()).toEqual({ id: '1', name: 'Second' });
    expect(mut.isPending()).toBe(true);

    // Fail first after second already won — latest call result stays intact
    const staleErr = new Error('stale failure');
    call1.error(staleErr);
    await expect(first).rejects.toBe(staleErr);
    expect(mut.lastResult()).toEqual({ id: '1', name: 'Second' });
    expect(mut.status()).toBe('success');
    expect(mut.isPending()).toBe(false);

    // Double settlement throws
    expect(() => call2.flush({ id: '1', name: 'Again' })).toThrow();
    expect(() => call1.error(new Error('again'))).toThrow();
    controller.verify();
  });

  it('runs Setup Factories and preserves real QueryEngine caching, deduplication, SKIP, invalidation, and reset', async () => {
    const setupSpy = vi.fn();

    @Injectable({ providedIn: 'root' })
    class SetupToken {
      readonly prefix = 'tag';
    }

    const list = defineQuery(() => {
      const token = inject(SetupToken);
      setupSpy(token.prefix);
      return {
        handler: (): Promise<Item[]> => Promise.reject(new Error('should not run')),
        tags: [itemTags.all()],
      };
    });

    const byId = defineQuery({
      handler: (_id: string): Promise<Item> => Promise.reject(new Error('should not run')),
      tags: (id) => [itemTags.byId(id)],
    });

    const update = defineMutation({
      handler: (_args: { id: string; name: string }): Promise<Item> =>
        Promise.reject(new Error('should not run')),
      invalidates: (_args, item) => [itemTags.all(), itemTags.byId(item.id)],
    });

    TestBed.configureTestingModule({ providers: [provideGyroTesting()] });
    const controller = TestBed.inject(GyroTestingController);

    const selectedId = signal<string | typeof SKIP>(SKIP);

    @Component({ selector: 'lib-engine-host', template: '' })
    class Host {
      readonly listA = injectQuery(list);
      readonly listB = injectQuery(list);
      readonly detail = injectQuery(byId, selectedId);
      readonly update = injectMutation(update);
      readonly gyro = injectGyro();
    }

    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const { listA, listB, detail, update: updateRef, gyro } = fixture.componentInstance;

    // Setup Factory ran once; two subscribers to `list` deduplicated into one pending call; `SKIP` fired nothing.
    expect(setupSpy).toHaveBeenCalledTimes(1);
    expect(setupSpy).toHaveBeenCalledWith('tag');
    expect(detail.status()).toBe('idle');
    controller.expectNone(byId);

    const listCall = controller.expectOne(list);
    listCall.flush([{ id: '1', name: 'Initial' }]);
    await vi.waitFor(() => expect(listA.data()).toEqual([{ id: '1', name: 'Initial' }]));
    expect(listB.data()).toEqual([{ id: '1', name: 'Initial' }]);

    // Un-SKIP detail
    selectedId.set('1');
    fixture.detectChanges();
    controller.expectOne(byId, '1').flush({ id: '1', name: 'Initial' });
    await vi.waitFor(() => expect(detail.data()).toEqual({ id: '1', name: 'Initial' }));

    // Mutation flush triggers real tag invalidation on both subscribed queries
    const mutPromise = updateRef.mutateAsync({ id: '1', name: 'Updated' });
    controller.expectOne(update).flush({ id: '1', name: 'Updated' });
    await mutPromise;

    controller.expectOne(list).flush([{ id: '1', name: 'Updated' }]);
    controller.expectOne(byId, '1').flush({ id: '1', name: 'Updated' });
    await vi.waitFor(() => expect(listA.data()).toEqual([{ id: '1', name: 'Updated' }]));
    await vi.waitFor(() => expect(detail.data()).toEqual({ id: '1', name: 'Updated' }));

    // ref.invalidate() and gyro.invalidate() trigger refetches
    detail.invalidate();
    controller.expectOne(byId, '1').flush({ id: '1', name: 'Refetched' });
    await vi.waitFor(() => expect(detail.data()).toEqual({ id: '1', name: 'Refetched' }));

    gyro.invalidate(itemTags.all());
    controller.expectOne(list).flush([{ id: '1', name: 'Refetched' }]);
    await vi.waitFor(() => expect(listA.data()).toEqual([{ id: '1', name: 'Refetched' }]));

    // gyro.reset() clears cache and detaches refs
    gyro.reset();
    expect(listA.status()).toBe('idle');
    expect(detail.status()).toBe('idle');
    controller.verify();
  });

  it('bypasses Standard Schema validation when flushing typed TData outputs', async () => {
    // Transforming schema: wire input is a numeric string, output is a number.
    const StringToNumber = type('string.numeric.parse');

    const countQuery = defineQuery({
      handler: (): Promise<unknown> => Promise.resolve('0'),
      schema: StringToNumber,
    });
    const increment = defineMutation({
      handler: (): Promise<unknown> => Promise.resolve('0'),
      schema: StringToNumber,
    });
    const compute = defineAction({
      handler: (): Promise<unknown> => Promise.resolve('0'),
      schema: StringToNumber,
    });

    TestBed.configureTestingModule({ providers: [provideGyroTesting()] });
    const controller = TestBed.inject(GyroTestingController);

    @Component({ selector: 'lib-schema-bypass-host', template: '' })
    class Host {
      readonly count = injectQuery(countQuery);
      readonly inc = injectMutation(increment);
      readonly comp = injectAction(compute);
    }

    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const { count, inc, comp } = fixture.componentInstance;

    // Passing `number` (TData output) would fail Standard Schema if validation ran, because schema expects a string.
    const qCall = controller.expectOne(countQuery);
    expectTypeOf(qCall).toEqualTypeOf<TestCall<void, number>>();
    qCall.flush(42);
    await vi.waitFor(() => expect(count.data()).toBe(42));

    const mPromise = inc.mutateAsync();
    const mCall = controller.expectOne(increment);
    expectTypeOf(mCall).toEqualTypeOf<TestCall<void, number>>();
    mCall.flush(43);
    await expect(mPromise).resolves.toBe(43);

    const aPromise = comp.runAsync();
    const aCall = controller.expectOne(compute);
    expectTypeOf(aCall).toEqualTypeOf<TestCall<void, number>>();
    aCall.flush(99);
    await expect(aPromise).resolves.toBe(99);

    controller.verify();
  });

  it('propagates aborts from injectGyro().reset() to in-flight TestCall.signal and TestCall.aborted', () => {
    const qDef = defineQuery({ handler: (): Promise<string> => Promise.resolve('') });
    const mDef = defineMutation({ handler: (): Promise<string> => Promise.resolve('') });
    const aDef = defineAction({ handler: (): Promise<string> => Promise.resolve('') });

    TestBed.configureTestingModule({ providers: [provideGyroTesting()] });
    const controller = TestBed.inject(GyroTestingController);

    @Component({ selector: 'lib-abort-test-host', template: '' })
    class Host {
      readonly q = injectQuery(qDef);
      readonly m = injectMutation(mDef);
      readonly a = injectAction(aDef);
      readonly gyro = injectGyro();
    }

    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const host = fixture.componentInstance;

    host.m.mutate();
    host.a.run();

    const qCall = controller.expectOne(qDef);
    const mCall = controller.expectOne(mDef);
    const aCall = controller.expectOne(aDef);

    const onQueryAbort = vi.fn();
    qCall.signal.addEventListener('abort', onQueryAbort);

    expect(qCall.aborted).toBe(false);
    expect(mCall.aborted).toBe(false);
    expect(aCall.aborted).toBe(false);

    host.gyro.reset();

    expect(qCall.aborted).toBe(true);
    expect(qCall.signal.aborted).toBe(true);
    expect(onQueryAbort).toHaveBeenCalledTimes(1);
    expect(mCall.aborted).toBe(true);
    expect(aCall.aborted).toBe(true);
    controller.verify();
  });

  it("runs a mutation's optimistic hook through the real engine, showing its change while the call is pending, then flushed or failed", async () => {
    const list = defineQuery({ handler: (): Promise<Item[]> => Promise.resolve([]) });
    const rename = defineMutation({
      handler: (args: { id: string; name: string }): Promise<Item> => Promise.resolve(args),
      optimistic: ({ id, name }, ctx) =>
        ctx.update(list, (items) =>
          items.map((item) => (item.id === id ? { ...item, name } : item)),
        ),
    });
    TestBed.configureTestingModule({ providers: [provideGyroTesting()] });
    const controller = TestBed.inject(GyroTestingController);

    @Component({ selector: 'lib-optimistic-host', template: '' })
    class Host {
      readonly items = injectQuery(list);
      readonly rename = injectMutation(rename);
    }

    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const { items, rename: ref } = fixture.componentInstance;
    controller.expectOne(list).flush([{ id: '1', name: 'Alpha' }]);
    await vi.waitFor(() => expect(items.data()).toEqual([{ id: '1', name: 'Alpha' }]));

    ref.mutate({ id: '1', name: 'Beta' });
    expect(items.data()).toEqual([{ id: '1', name: 'Beta' }]);
    controller.expectOne(rename).error(new Error('Down'));
    await vi.waitFor(() => expect(ref.status()).toBe('error'));
    expect(items.data()).toEqual([{ id: '1', name: 'Alpha' }]);
    controller.expectOne(list).flush([{ id: '1', name: 'Alpha' }]);

    ref.mutate({ id: '1', name: 'Gamma' });
    controller.expectOne(rename).flush({ id: '1', name: 'Gamma' });
    await vi.waitFor(() => expect(ref.status()).toBe('success'));
    expect(items.data()).toEqual([{ id: '1', name: 'Gamma' }]);
    controller.expectOne(list).flush([{ id: '1', name: 'Gamma from the server' }]);
    await vi.waitFor(() =>
      expect(items.data()).toEqual([{ id: '1', name: 'Gamma from the server' }]),
    );
    controller.verify();
  });

  describe('per-TestBed isolation', () => {
    const sharedProviders = [provideGyroTesting()];
    const sharedQuery = defineQuery({ handler: (): Promise<string> => Promise.resolve('real') });

    @Component({ selector: 'lib-iso-host', template: '' })
    class IsolationHost {
      readonly q = injectQuery(sharedQuery);
    }

    it('leaves a pending call and cached state in the first TestBed without leaking', async () => {
      TestBed.configureTestingModule({ providers: sharedProviders });
      const controller = TestBed.inject(GyroTestingController);
      const fixture = TestBed.createComponent(IsolationHost);
      fixture.detectChanges();

      controller.expectOne(sharedQuery).flush('from-test-1');
      await vi.waitFor(() => expect(fixture.componentInstance.q.data()).toBe('from-test-1'));

      // Leave an unmatched pending call on purpose at the end of test 1
      fixture.componentInstance.q.invalidate();
      expect(() => controller.verify()).toThrow();
    });

    it('starts the next TestBed with an empty controller and empty QueryEngine cache', () => {
      TestBed.configureTestingModule({ providers: sharedProviders });
      const controller = TestBed.inject(GyroTestingController);

      // No leaked pending calls from test 1
      controller.verify();

      // No leaked cached data from test 1 — mounting triggers a fresh pending call
      const fixture = TestBed.createComponent(IsolationHost);
      fixture.detectChanges();
      expect(fixture.componentInstance.q.data()).toBeUndefined();
      expect(fixture.componentInstance.q.isLoading()).toBe(true);
      controller.expectOne(sharedQuery);
      controller.verify();
    });
  });

  describe('declarative stubs', () => {
    it('serves initial stub() and stubError() entries from provideGyroTesting() across queries, mutations, and actions', async () => {
      const realHandler = vi.fn(() => Promise.reject(new Error('real handler must not run')));

      const list = defineQuery({ handler: (): Promise<Item[]> => realHandler() });
      const rename = defineMutation({
        handler: (_args: { id: string; name: string }): Promise<Item> => realHandler(),
      });
      const exportAll = defineAction({ handler: (): Promise<number> => realHandler() });
      const failingQuery = defineQuery({ handler: (): Promise<string> => realHandler() });
      const failingMutation = defineMutation({
        handler: (_id: string): Promise<void> => realHandler(),
      });
      const failingAction = defineAction({ handler: (): Promise<void> => realHandler() });

      const queryErr = new Error('query failed');
      const mutationErr = { status: 409, reason: 'conflict' };
      const actionErr = new Error('action failed');

      const initialStubs: readonly GyroStub[] = [
        stub(list, [{ id: '1', name: 'Alpha' }]),
        stub(rename, ({ id, name }) => ({ id, name })),
        stub(exportAll, 3),
        stubError(failingQuery, queryErr),
        stubError(failingMutation, mutationErr),
        stubError(failingAction, actionErr),
      ];

      TestBed.configureTestingModule({ providers: [provideGyroTesting(...initialStubs)] });
      const controller = TestBed.inject(GyroTestingController);

      @Component({ selector: 'lib-initial-stubs-host', template: '' })
      class Host {
        readonly items = injectQuery(list);
        readonly failing = injectQuery(failingQuery);
        readonly rename = injectMutation(rename);
        readonly failingMut = injectMutation(failingMutation);
        readonly exportAll = injectAction(exportAll);
        readonly failingAct = injectAction(failingAction);
      }

      const fixture = TestBed.createComponent(Host);
      fixture.detectChanges();
      const host = fixture.componentInstance;

      await vi.waitFor(() => expect(host.items.data()).toEqual([{ id: '1', name: 'Alpha' }]));
      await vi.waitFor(() => expect(host.failing.error()).toBe(queryErr));

      await expect(host.rename.mutateAsync({ id: '1', name: 'Beta' })).resolves.toEqual({
        id: '1',
        name: 'Beta',
      });
      await expect(host.failingMut.mutateAsync('1')).rejects.toBe(mutationErr);

      await expect(host.exportAll.runAsync()).resolves.toBe(3);
      await expect(host.failingAct.runAsync()).rejects.toBe(actionErr);

      expect(realHandler).not.toHaveBeenCalled();
      controller.expectNone(list);
      controller.expectNone(rename);
      controller.expectNone(exportAll);
      controller.verify();
    });

    it('infers TArgs and TData in stub() for static values, sync/async handlers, and zero-arg overloads', async () => {
      const list = defineQuery({ handler: (): Promise<Item[]> => Promise.resolve([]) });
      const byId = defineQuery({
        handler: (_id: string): Promise<Item> => Promise.resolve({ id: '', name: '' }),
      });
      const rename = defineMutation({
        handler: (_args: { id: string; name: string }): Promise<Item> =>
          Promise.resolve({ id: '', name: '' }),
      });
      const ping = defineAction({ handler: (): Promise<boolean> => Promise.resolve(false) });

      const seenSignals: AbortSignal[] = [];

      const listStub = stub(list, () => [{ id: '1', name: 'FromZeroArgFn' }]);
      const byIdStub = stub(byId, async (id, ctx) => {
        expectTypeOf(id).toEqualTypeOf<string>();
        expectTypeOf(ctx).toEqualTypeOf<{ readonly signal: AbortSignal }>();
        seenSignals.push(ctx.signal);
        return { id, name: `Item ${id}` };
      });
      const renameStub = stub(rename, (args, ctx) => {
        expectTypeOf(args).toEqualTypeOf<{ id: string; name: string }>();
        expectTypeOf(ctx).toEqualTypeOf<{ readonly signal: AbortSignal }>();
        seenSignals.push(ctx.signal);
        return Promise.resolve({ id: args.id, name: args.name.toUpperCase() });
      });
      const pingStub = stub(ping, async () => true);

      // Type-level negative checks: mismatched static values, return types, or arg types fail tsc.
      void (() => {
        // @ts-expect-error static value must match Item[]
        stub(list, 'not-an-array');
        // @ts-expect-error zero-arg handler return must match Item[] | Promise<Item[]>
        stub(list, () => 123);
        // @ts-expect-error handler arg type must match string
        stub(byId, (id: number) => ({ id: String(id), name: '' }));
        // @ts-expect-error handler return must match Item | Promise<Item>
        stub(byId, (id) => id);
      });

      TestBed.configureTestingModule({
        providers: [provideGyroTesting(listStub, byIdStub, renameStub, pingStub)],
      });
      const controller = TestBed.inject(GyroTestingController);

      @Component({ selector: 'lib-stub-inference-host', template: '' })
      class Host {
        readonly list = injectQuery(list);
        readonly detail = injectQuery(byId, () => '42');
        readonly rename = injectMutation(rename);
        readonly ping = injectAction(ping);
      }

      const fixture = TestBed.createComponent(Host);
      fixture.detectChanges();
      const host = fixture.componentInstance;

      await vi.waitFor(() =>
        expect(host.list.data()).toEqual([{ id: '1', name: 'FromZeroArgFn' }]),
      );
      await vi.waitFor(() => expect(host.detail.data()).toEqual({ id: '42', name: 'Item 42' }));
      await expect(host.rename.mutateAsync({ id: '42', name: 'updated' })).resolves.toEqual({
        id: '42',
        name: 'UPDATED',
      });
      await expect(host.ping.runAsync()).resolves.toBe(true);

      expect(seenSignals).toHaveLength(2);
      expect(seenSignals.every((s) => s instanceof AbortSignal)).toBe(true);
      controller.verify();
    });

    it('turns a synchronous throw inside a stub() handler into a rejected call', async () => {
      const boom = new Error('sync boom');
      const list = defineQuery({ handler: (): Promise<Item[]> => Promise.resolve([]) });

      TestBed.configureTestingModule({
        providers: [
          provideGyroTesting(
            stub(list, () => {
              throw boom;
            }),
          ),
        ],
      });
      const controller = TestBed.inject(GyroTestingController);

      @Component({ selector: 'lib-stub-sync-throw-host', template: '' })
      class Host {
        readonly list = injectQuery(list);
      }

      const fixture = TestBed.createComponent(Host);
      fixture.detectChanges();

      await vi.waitFor(() => expect(fixture.componentInstance.list.error()).toBe(boom));
      expect(fixture.componentInstance.list.status()).toBe('error');
      controller.verify();
    });

    it('supports error factory functions in stubError() with inferred args and ctx', async () => {
      const list = defineQuery({ handler: (): Promise<Item[]> => Promise.resolve([]) });
      const byId = defineQuery({
        handler: (_id: string): Promise<Item> => Promise.resolve({ id: '', name: '' }),
      });

      const seenSignals: AbortSignal[] = [];

      // Type-level negative check: mismatched error factory arg type fails tsc.
      void (() => {
        // @ts-expect-error error factory arg type must match string
        stubError(byId, (id: number) => new Error(String(id)));
      });

      TestBed.configureTestingModule({
        providers: [
          provideGyroTesting(
            stubError(list, () => new Error('zero-arg factory error')),
            stubError(byId, (id, ctx) => {
              expectTypeOf(id).toEqualTypeOf<string>();
              expectTypeOf(ctx).toEqualTypeOf<{ readonly signal: AbortSignal }>();
              seenSignals.push(ctx.signal);
              return new Error(`missing:${id}`);
            }),
          ),
        ],
      });
      const controller = TestBed.inject(GyroTestingController);

      @Component({ selector: 'lib-stub-error-factory-host', template: '' })
      class Host {
        readonly list = injectQuery(list);
        readonly detail = injectQuery(byId, () => '99');
      }

      const fixture = TestBed.createComponent(Host);
      fixture.detectChanges();
      const host = fixture.componentInstance;

      await vi.waitFor(() =>
        expect(host.list.error()).toEqual(new Error('zero-arg factory error')),
      );
      await vi.waitFor(() => expect(host.detail.error()).toEqual(new Error('missing:99')));
      expect(seenSignals).toHaveLength(1);
      expect(seenSignals[0]).toBeInstanceOf(AbortSignal);
      controller.verify();
    });

    it('bypasses Standard Schema validation and triggers real invalidates tag refetches for stubbed calls', async () => {
      const StringToNumber = type('string.numeric.parse');

      let serverCount = 10;
      const countQuery = defineQuery({
        handler: (): Promise<unknown> => Promise.reject(new Error('real handler must not run')),
        tags: [itemTags.all()],
        schema: StringToNumber,
      });
      const bump = defineMutation({
        handler: (_delta: number): Promise<unknown> =>
          Promise.reject(new Error('real handler must not run')),
        invalidates: [itemTags.all()],
        schema: StringToNumber,
      });

      TestBed.configureTestingModule({
        providers: [
          provideGyroTesting(
            stub(countQuery, () => serverCount),
            stub(bump, (delta) => {
              serverCount += delta;
              return serverCount;
            }),
          ),
        ],
      });
      const controller = TestBed.inject(GyroTestingController);

      @Component({ selector: 'lib-stub-schema-inv-host', template: '' })
      class Host {
        readonly count = injectQuery(countQuery);
        readonly bump = injectMutation(bump);
      }

      const fixture = TestBed.createComponent(Host);
      fixture.detectChanges();
      const host = fixture.componentInstance;

      // Passing `number` (TData output) bypasses StringToNumber schema validation.
      await vi.waitFor(() => expect(host.count.data()).toBe(10));

      // Stubbed mutation resolves without queuing and invalidates `countQuery` via real `invalidates`.
      await expect(host.bump.mutateAsync(5)).resolves.toBe(15);
      await vi.waitFor(() => expect(host.count.data()).toBe(15));

      controller.expectNone(countQuery);
      controller.expectNone(bump);
      controller.verify();
    });

    it('adds and replaces stubs at runtime via controller.stub() and controller.stubError()', async () => {
      const list = defineQuery({
        handler: (): Promise<Item[]> => Promise.reject(new Error('real handler must not run')),
        tags: [itemTags.all()],
      });
      const update = defineMutation({
        handler: (_args: { id: string; name: string }): Promise<Item> =>
          Promise.reject(new Error('real handler must not run')),
        invalidates: [itemTags.all()],
      });

      TestBed.configureTestingModule({
        providers: [
          provideGyroTesting(
            stub(list, [{ id: '1', name: 'Initial' }]),
            stub(update, ({ id, name }) => ({ id, name })),
          ),
        ],
      });
      const controller = TestBed.inject(GyroTestingController);

      @Component({ selector: 'lib-runtime-stub-host', template: '' })
      class Host {
        readonly list = injectQuery(list);
        readonly update = injectMutation(update);
      }

      const fixture = TestBed.createComponent(Host);
      fixture.detectChanges();
      const host = fixture.componentInstance;

      await vi.waitFor(() => expect(host.list.data()).toEqual([{ id: '1', name: 'Initial' }]));

      // Replace stub before mutation so the post-mutation refetch returns updated data.
      controller.stub(list, [{ id: '1', name: 'Updated' }]);
      await host.update.mutateAsync({ id: '1', name: 'Updated' });
      await vi.waitFor(() => expect(host.list.data()).toEqual([{ id: '1', name: 'Updated' }]));

      // Replace with an error stub at runtime.
      const offline = new Error('offline');
      controller.stubError(list, offline);
      host.list.invalidate();
      await vi.waitFor(() => expect(host.list.error()).toBe(offline));
      expect(host.list.status()).toBe('error');

      // Replace error stub with a fake handler returning recovered data.
      controller.stub(list, () => [{ id: '1', name: 'Recovered' }]);
      host.list.invalidate();
      await vi.waitFor(() => expect(host.list.data()).toEqual([{ id: '1', name: 'Recovered' }]));
      expect(host.list.status()).toBe('success');

      controller.verify();
    });

    it('removes a declarative stub via controller.clearStub() so subsequent calls are captured as pending', async () => {
      const list = defineQuery({
        handler: (): Promise<Item[]> => Promise.reject(new Error('real handler must not run')),
      });

      TestBed.configureTestingModule({
        providers: [provideGyroTesting(stub(list, [{ id: '1', name: 'Stubbed' }]))],
      });
      const controller = TestBed.inject(GyroTestingController);

      @Component({ selector: 'lib-clear-stub-host', template: '' })
      class Host {
        readonly list = injectQuery(list);
      }

      const fixture = TestBed.createComponent(Host);
      fixture.detectChanges();
      const host = fixture.componentInstance;

      await vi.waitFor(() => expect(host.list.data()).toEqual([{ id: '1', name: 'Stubbed' }]));
      controller.verify();

      // Clear the stub and trigger a refetch — it must now queue as a pending call.
      controller.clearStub(list);
      host.list.invalidate();

      expect(host.list.isFetching()).toBe(true);
      const pendingCall = controller.expectOne(list);
      pendingCall.flush([{ id: '1', name: 'Flushed' }]);
      await vi.waitFor(() => expect(host.list.data()).toEqual([{ id: '1', name: 'Flushed' }]));

      // Clearing an already-unstubbed definition is a safe no-op.
      expect(() => controller.clearStub(list)).not.toThrow();
      controller.verify();
    });

    it('isolates runtime stub mutations when provideGyroTesting(...stubs) is reused across TestBeds', async () => {
      const sharedQuery = defineQuery({
        handler: (): Promise<string> => Promise.reject(new Error('real handler must not run')),
      });
      const sharedProviders = [provideGyroTesting(stub(sharedQuery, 'initial'))];

      @Component({ selector: 'lib-stub-iso-host', template: '' })
      class StubIsoHost {
        readonly q = injectQuery(sharedQuery);
      }

      // First TestBed overrides the stub
      TestBed.configureTestingModule({ providers: sharedProviders });
      const controller1 = TestBed.inject(GyroTestingController);
      controller1.stub(sharedQuery, 'mutated');
      const fixture1 = TestBed.createComponent(StubIsoHost);
      fixture1.detectChanges();
      await vi.waitFor(() => expect(fixture1.componentInstance.q.data()).toBe('mutated'));

      // Reset TestBed and reuse the same providers array
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({ providers: sharedProviders });
      const fixture2 = TestBed.createComponent(StubIsoHost);
      fixture2.detectChanges();
      await vi.waitFor(() => expect(fixture2.componentInstance.q.data()).toBe('initial'));
    });
  });

  describe('paginated queries', () => {
    interface ItemPage {
      items: Item[];
      total: number;
    }
    interface SkipTake {
      skip: number;
      take: number;
    }

    /** Items by group, two a page, that a short page ends. */
    const grouped = definePaginatedQuery({
      firstPage: { skip: 0, take: 2 },
      handler: (_group: string, _ctx): Promise<ItemPage> =>
        Promise.reject(new Error('real handler must not run')),
      items: (result) => result.items,
      nextPage: (result, { skip, take }) =>
        result.items.length < take ? undefined : { skip: skip + take, take },
    });

    const item = (id: number): Item => ({ id: String(id), name: `Item ${id}` });
    const pageOf = (...ids: number[]): ItemPage => ({ items: ids.map(item), total: 3 });
    const first = { skip: 0, take: 2 };
    const second = { skip: 2, take: 2 };

    /** Mounts a component reading `grouped` for the group `a`. */
    function mount(...stubs: GyroStub[]) {
      TestBed.configureTestingModule({ providers: [provideGyroTesting(...stubs)] });
      @Component({ selector: 'lib-paginated-host', template: '' })
      class Host {
        readonly items = injectPaginatedQuery(grouped, () => 'a');
      }
      const fixture = TestBed.createComponent(Host);
      fixture.detectChanges();
      const { items } = fixture.componentInstance;
      return {
        controller: TestBed.inject(GyroTestingController),
        items,
        ids: () => items.data()?.map(({ id }) => id),
      };
    }

    /** `mount`, with its first page loaded. */
    async function mountLoaded() {
      const host = mount();
      host.controller.expectOne(grouped).flush(pageOf(1, 2));
      await vi.waitFor(() => expect(host.ids()).toEqual(['1', '2']));
      return host;
    }

    it("hands out one call per page with its Page, and runs the definition's own `items` and `nextPage` on what is flushed", async () => {
      const { controller, items, ids } = mount();

      const firstCall = controller.expectOne(grouped, 'a');
      expectTypeOf(firstCall).toEqualTypeOf<PaginatedTestCall<string, SkipTake, ItemPage>>();
      expect(firstCall.args).toBe('a');
      expect(firstCall.page).toEqual(first);
      firstCall.flush(pageOf(1, 2));
      await vi.waitFor(() => expect(ids()).toEqual(['1', '2']));
      expect(items.hasMore()).toBe(true);
      controller.expectNone(grouped);

      items.loadMore();
      const secondCall = controller.expectOne(grouped, 'a');
      expect(secondCall.page).toEqual(second);
      secondCall.flush(pageOf(3));
      await vi.waitFor(() => expect(ids()).toEqual(['1', '2', '3']));
      expect(items.hasMore()).toBe(false);
      expect(items.lastResult()).toEqual(pageOf(3));
      controller.verify();
    });

    it('hands out the calls of a refresh one after the other', async () => {
      const { controller, items, ids } = await mountLoaded();
      items.loadMore();
      controller.expectOne(grouped).flush(pageOf(3));
      await vi.waitFor(() => expect(ids()).toEqual(['1', '2', '3']));

      items.invalidate();
      controller.expectOne(grouped, (group) => group === 'a').flush(pageOf(0, 1));
      const next = await vi.waitFor(() => controller.expectOne(grouped));
      expect(next.page).toEqual(second);
      expect(ids()).toEqual(['1', '2', '3']);
      next.flush(pageOf(2));

      await vi.waitFor(() => expect(ids()).toEqual(['0', '1', '2']));
      controller.verify();
    });

    it("shows a failed first page as the query's error", async () => {
      const { controller, items } = mount();
      const down = new Error('Down');

      controller.expectOne(grouped).error(down);

      await vi.waitFor(() => expect(items.error()).toBe(down));
      expect(items.status()).toBe('error');
      expect(items.loadMoreError()).toBeUndefined();
    });

    it('keeps the loaded items when a later page fails, and hands out a new call for that page', async () => {
      const { controller, items, ids } = await mountLoaded();
      const down = new Error('Down');

      items.loadMore();
      controller.expectOne(grouped).error(down);
      await vi.waitFor(() => expect(items.loadMoreError()).toBe(down));
      expect(items.status()).toBe('success');
      expect(ids()).toEqual(['1', '2']);
      controller.expectNone(grouped);

      items.loadMore();
      const retry = controller.expectOne(grouped);
      expect(retry.page).toEqual(second);
      retry.flush(pageOf(3));
      await vi.waitFor(() => expect(ids()).toEqual(['1', '2', '3']));
    });

    it('matches on args in match() and expectNone(), and hands out the first cursor of a zero-arg query', () => {
      const messages = definePaginatedQuery({
        // The cast says what a later cursor is, as the first one is missing.
        firstPage: undefined as string | undefined,
        handler: (_args, _ctx): Promise<{ ids: number[]; cursor: string | null }> =>
          Promise.reject(new Error('real handler must not run')),
        items: (result) => result.ids,
        nextPage: (result) => result.cursor,
      });
      TestBed.configureTestingModule({ providers: [provideGyroTesting()] });
      const controller = TestBed.inject(GyroTestingController);
      @Component({ selector: 'lib-paginated-match-host', template: '' })
      class Host {
        readonly a = injectPaginatedQuery(grouped, () => 'a');
        readonly b = injectPaginatedQuery(grouped, () => 'b');
        readonly messages = injectPaginatedQuery(messages);
      }
      TestBed.createComponent(Host).detectChanges();

      controller.expectNone(grouped, 'c');
      expect(() => controller.expectNone(grouped, 'b')).toThrow();
      const calls = controller.match(grouped, (group) => group !== 'a');
      expectTypeOf(calls).toEqualTypeOf<PaginatedTestCall<string, SkipTake, ItemPage>[]>();
      expect(calls.map(({ args, page }) => ({ args, page }))).toEqual([{ args: 'b', page: first }]);
      controller.expectNone(grouped, 'b');
      expect(controller.match(grouped).map(({ args }) => args)).toEqual(['a']);

      const message = controller.expectOne(messages);
      expectTypeOf(message.page).toEqualTypeOf<string | undefined>();
      expect(message.args).toBeUndefined();
      expect(message.page).toBeUndefined();
      controller.verify();
    });

    it('answers every page from a stub function that gets the args and the Page, until clearStub()', async () => {
      const seen: { group: string; page: SkipTake }[] = [];
      const { controller, items, ids } = mount(
        stub(grouped, (group, { page, signal }) => {
          expectTypeOf(group).toEqualTypeOf<string>();
          expectTypeOf(page).toEqualTypeOf<SkipTake>();
          expectTypeOf(signal).toEqualTypeOf<AbortSignal>();
          seen.push({ group, page });
          return page.skip === 0 ? pageOf(1, 2) : pageOf(3, 4);
        }),
      );

      await vi.waitFor(() => expect(ids()).toEqual(['1', '2']));
      items.loadMore();
      await vi.waitFor(() => expect(ids()).toEqual(['1', '2', '3', '4']));
      expect(seen).toEqual([
        { group: 'a', page: first },
        { group: 'a', page: second },
      ]);
      controller.verify();

      controller.clearStub(grouped);
      items.loadMore();
      expect(controller.expectOne(grouped).page).toEqual({ skip: 4, take: 2 });
    });

    it('fails a page from a stubError() value or function, and takes a fixed Page Result', async () => {
      const { controller, items, ids } = mount(stub(grouped, pageOf(1, 2)));
      await vi.waitFor(() => expect(ids()).toEqual(['1', '2']));

      controller.stubError(grouped, (group, { page }) => {
        expectTypeOf(page).toEqualTypeOf<SkipTake>();
        return `${group} failed at ${page.skip}`;
      });
      items.loadMore();
      await vi.waitFor(() => expect(items.loadMoreError()).toBe('a failed at 2'));

      const down = new Error('Down');
      controller.stubError(grouped, down);
      items.loadMore();
      await vi.waitFor(() => expect(items.loadMoreError()).toBe(down));

      controller.stub(grouped, pageOf(3));
      items.loadMore();
      await vi.waitFor(() => expect(ids()).toEqual(['1', '2', '3']));
    });

    it('hands the Page to a stub function of a zero-arg query too', async () => {
      const numbered = definePaginatedQuery({
        firstPage: 1,
        handler: (_args, _ctx): Promise<number[]> => Promise.resolve([]),
        items: (result) => result,
        nextPage: (_result, page) => page + 1,
      });
      TestBed.configureTestingModule({
        providers: [provideGyroTesting(stub(numbered, (_args, { page }) => [page * 10]))],
      });
      @Component({ selector: 'lib-paginated-zero-arg-host', template: '' })
      class Host {
        readonly numbers = injectPaginatedQuery(numbered);
      }
      const fixture = TestBed.createComponent(Host);
      fixture.detectChanges();
      const { numbers } = fixture.componentInstance;
      await vi.waitFor(() => expect(numbers.data()).toEqual([10]));

      TestBed.inject(GyroTestingController).stubError(numbered, (_args, { page }) => page);
      numbers.loadMore();

      await vi.waitFor(() => expect(numbers.loadMoreError()).toBe(2));
    });

    it('rejects wrong args, Pages and Page Results at compile time', () => {
      const { controller } = mount();
      const call = controller.expectOne(grouped);

      void (() => {
        // @ts-expect-error args must be a string
        controller.expectOne(grouped, 1);
        // @ts-expect-error a Page Result must be an `ItemPage`, not the list of items
        call.flush([item(1)]);
        // @ts-expect-error a Page Result must be an `ItemPage`, not the list of items
        stub(grouped, [item(1)]);
        // @ts-expect-error a stub function must return an `ItemPage`
        stub(grouped, (_group, { page }) => page);
        // @ts-expect-error a Page is `{ skip, take }`
        stub(grouped, (_group, { page }: { page: string }) => pageOf(page.length));
        // @ts-expect-error a Page is `{ skip, take }`
        stubError(grouped, (_group, { page }: { page: string }) => page);
      });
    });
  });
});
