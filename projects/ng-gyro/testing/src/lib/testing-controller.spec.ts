import { Component, inject, Injectable, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { type } from 'arktype';
import {
  defineAction,
  defineMutation,
  defineQuery,
  defineTag,
  injectAction,
  injectGyro,
  injectMutation,
  injectQuery,
  SKIP,
} from 'ng-gyro';
import {
  GyroTestingController,
  provideGyroTesting,
  type MatchPredicate,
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
});
