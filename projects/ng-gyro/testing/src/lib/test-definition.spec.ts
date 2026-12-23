import { HttpClient, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { inject, Injectable } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { type } from 'arktype';
import {
  defineAction,
  defineMutation,
  definePaginatedQuery,
  defineQuery,
  defineTag,
  SchemaValidationError,
} from 'ng-gyro';
import {
  provideGyroTesting,
  testDefinition,
  type ActionTestHandle,
  type DefinitionRunOptions,
  type MutationTestHandle,
  type PaginatedQueryTestHandle,
  type QueryTestHandle,
} from '../public-api';

interface Item {
  readonly id: string;
  readonly name: string;
}

const itemTags = {
  all: defineTag('items'),
  byId: defineTag((id: string) => `item:${id}`),
};

function controlledSubscribable<T>() {
  let activeObserver:
    | { next: (value: T) => void; error: (err: unknown) => void; complete: () => void }
    | undefined;
  const unsubscribe = vi.fn();
  const subscribe = vi.fn(
    (observer: {
      next: (value: T) => void;
      error: (err: unknown) => void;
      complete: () => void;
    }) => {
      activeObserver = observer;
      return { unsubscribe };
    },
  );
  return {
    subscribable: { subscribe },
    subscribe,
    unsubscribe,
    next: (value: T) => activeObserver?.next(value),
    error: (err: unknown) => activeObserver?.error(err),
    complete: () => activeObserver?.complete(),
  };
}

describe('testDefinition', () => {
  describe('TestBed injection context', () => {
    it('executes the setup factory inside TestBed.runInInjectionContext with mocked services', async () => {
      @Injectable()
      class ItemService {
        fetch = vi.fn(async (id: string): Promise<Item> => ({ id, name: `Item ${id}` }));
      }

      const byId = defineQuery(() => {
        const service = inject(ItemService);
        return {
          handler: (id: string) => service.fetch(id),
          tags: (id) => [itemTags.byId(id)],
        };
      });

      const mockFetch = vi.fn(async (id: string): Promise<Item> => ({ id, name: `Mock ${id}` }));
      TestBed.configureTestingModule({
        providers: [{ provide: ItemService, useValue: { fetch: mockFetch } }],
      });

      const handle = testDefinition(byId);
      const result = await handle.run('42');

      expect(result).toEqual({ id: '42', name: 'Mock 42' });
      expect(mockFetch).toHaveBeenCalledWith('42');
    });

    it('works naturally with HttpClient and HttpTestingController', async () => {
      const list = defineQuery(() => {
        const http = inject(HttpClient);
        return {
          handler: () => http.get<Item[]>('/api/items'),
          tags: [itemTags.all()],
        };
      });

      TestBed.configureTestingModule({
        providers: [provideHttpClient(), provideHttpClientTesting()],
      });

      const httpTesting = TestBed.inject(HttpTestingController);
      const handle = testDefinition(list);

      const promise = handle.run();
      const req = httpTesting.expectOne('/api/items');
      expect(req.request.method).toBe('GET');
      req.flush([{ id: '1', name: 'Alpha' }]);

      await expect(promise).resolves.toEqual([{ id: '1', name: 'Alpha' }]);
      httpTesting.verify();
    });
  });

  describe('QueryDefinition -> QueryTestHandle', () => {
    it('returns a typed QueryTestHandle with run and tags for typed-arg queries', async () => {
      const byId = defineQuery({
        handler: async (id: string): Promise<Item> => ({ id, name: `Item ${id}` }),
        tags: (id) => [itemTags.all(), itemTags.byId(id)],
      });

      const handle = testDefinition(byId);
      expectTypeOf(handle).toEqualTypeOf<QueryTestHandle<string, Item>>();

      await expect(handle.run('7')).resolves.toEqual({ id: '7', name: 'Item 7' });
      expect(handle.tags('7')).toEqual([itemTags.all(), itemTags.byId('7')]);
    });

    it('omits args for zero-arg queries on run and tags', async () => {
      const list = defineQuery({
        handler: async (): Promise<Item[]> => [{ id: '1', name: 'Alpha' }],
        tags: [itemTags.all()],
      });

      const handle = testDefinition(list);
      expectTypeOf(handle).toEqualTypeOf<QueryTestHandle<void, Item[]>>();

      await expect(handle.run()).resolves.toEqual([{ id: '1', name: 'Alpha' }]);
      expect(handle.tags()).toEqual([itemTags.all()]);
    });

    it('returns an empty tag list when the query declares no tags', () => {
      const untagged = defineQuery({
        handler: async () => 'ok',
      });

      const handle = testDefinition(untagged);
      expect(handle.tags()).toEqual([]);
    });
  });

  describe('PaginatedQueryDefinition -> PaginatedQueryTestHandle', () => {
    interface ItemPage {
      items: Item[];
      total: number;
    }
    interface SkipTake {
      skip: number;
      take: number;
    }

    /** A query of items by group, two a page, that records what its handler was called with. */
    function paginatedItems() {
      const calls: { group: string; page: SkipTake; signal: AbortSignal }[] = [];
      const query = definePaginatedQuery({
        firstPage: { skip: 0, take: 2 },
        handler: async (group: string, { page, signal }): Promise<ItemPage> => {
          calls.push({ group, page, signal });
          return { items: [{ id: String(page.skip), name: group }], total: 9 };
        },
        items: (result) => result.items,
        nextPage: (result, { skip, take }) =>
          result.items.length < take ? undefined : { skip: skip + take, take },
        tags: (group) => [itemTags.byId(group)],
      });
      return { query, calls };
    }

    it('runs the first page by default, and any other page or signal it is given', async () => {
      const { query, calls } = paginatedItems();
      const { signal } = new AbortController();
      const handle = testDefinition(query);
      expectTypeOf(handle).toEqualTypeOf<
        PaginatedQueryTestHandle<string, Item, SkipTake, ItemPage>
      >();

      await expect(handle.run('a')).resolves.toEqual({ items: [{ id: '0', name: 'a' }], total: 9 });
      await expect(handle.run('a', { page: { skip: 4, take: 2 }, signal })).resolves.toEqual({
        items: [{ id: '4', name: 'a' }],
        total: 9,
      });

      expect(calls.map(({ page }) => page)).toEqual([
        { skip: 0, take: 2 },
        { skip: 4, take: 2 },
      ]);
      expect(calls[0].signal.aborted).toBe(false);
      expect(calls[1].signal).toBe(signal);
    });

    it('gives access to the items, next Page and tags of the definition', () => {
      const handle = testDefinition(paginatedItems().query);
      const items = [
        { id: '1', name: 'Alpha' },
        { id: '2', name: 'Beta' },
      ];

      expect(handle.items({ items, total: 9 })).toEqual(items);
      expect(handle.nextPage({ items, total: 9 }, { skip: 2, take: 2 })).toEqual({
        skip: 4,
        take: 2,
      });
      expect(handle.nextPage({ items: [], total: 9 }, { skip: 2, take: 2 })).toBeUndefined();
      expect(handle.tags('a')).toEqual([itemTags.byId('a')]);
    });

    it('takes no args for a zero-arg query, and never reads an args object as options', async () => {
      const numbered = definePaginatedQuery({
        firstPage: 1,
        handler: async (_args, { page }) => [page],
        items: (result) => result,
        nextPage: (_result, page) => page + 1,
      });
      const byPageSetting = definePaginatedQuery({
        firstPage: 1,
        handler: async (args: { page: string }, { page }) => [`${args.page} ${page}`],
        items: (result) => result,
        nextPage: (_result, page) => page + 1,
      });

      await expect(testDefinition(numbered).run()).resolves.toEqual([1]);
      await expect(testDefinition(numbered).run(undefined, { page: 3 })).resolves.toEqual([3]);
      expect(testDefinition(numbered).tags()).toEqual([]);
      await expect(testDefinition(byPageSetting).run({ page: 'wide' })).resolves.toEqual([
        'wide 1',
      ]);
    });

    it('rejects wrong args, Pages and Page Results at compile time', () => {
      const handle = testDefinition(paginatedItems().query);

      void (() => {
        // @ts-expect-error args must be a string
        void handle.run(1);
        // @ts-expect-error a Page must be `{ skip, take }`
        void handle.run('a', { page: 2 });
        // @ts-expect-error a Page Result must be an `ItemPage`
        handle.items([{ id: '1', name: 'Alpha' }]);
        // @ts-expect-error a Page must be `{ skip, take }`
        handle.nextPage({ items: [], total: 9 }, 2);
      });
    });
  });

  describe('MutationDefinition -> MutationTestHandle', () => {
    it('returns a typed MutationTestHandle with run and invalidates for typed-arg mutations', async () => {
      const rename = defineMutation({
        handler: async (args: { id: string; name: string }): Promise<Item> => ({
          id: args.id,
          name: args.name,
        }),
        invalidates: (args, result) => [itemTags.byId(args.id), itemTags.byId(result.id)],
      });

      const handle = testDefinition(rename);
      expectTypeOf(handle).toEqualTypeOf<MutationTestHandle<{ id: string; name: string }, Item>>();

      const result = await handle.run({ id: '3', name: 'Renamed' });
      expect(result).toEqual({ id: '3', name: 'Renamed' });
      expect(handle.invalidates({ id: '3', name: 'Renamed' }, result)).toEqual([
        itemTags.byId('3'),
        itemTags.byId('3'),
      ]);
    });

    it('omits args for zero-arg mutations on run and invalidates', async () => {
      const clearAll = defineMutation({
        handler: async (): Promise<number> => 5,
        invalidates: (_args, count) => (count > 0 ? [itemTags.all()] : []),
      });

      const handle = testDefinition(clearAll);
      expectTypeOf(handle).toEqualTypeOf<MutationTestHandle<void, number>>();

      const count = await handle.run();
      expect(count).toBe(5);
      expect(handle.invalidates(5)).toEqual([itemTags.all()]);
      expect(handle.invalidates(0)).toEqual([]);
    });

    it('returns an empty tag list when the mutation declares no invalidates', () => {
      const quiet = defineMutation({
        handler: async () => true,
      });

      const handle = testDefinition(quiet);
      expect(handle.invalidates(true)).toEqual([]);
    });
  });

  describe('ActionDefinition -> ActionTestHandle', () => {
    it('returns a typed ActionTestHandle with run and neither tags nor invalidates', async () => {
      const ping = defineAction({
        handler: async (target: string): Promise<boolean> => target === 'pong',
      });

      const handle = testDefinition(ping);
      expectTypeOf(handle).toEqualTypeOf<ActionTestHandle<string, boolean>>();

      await expect(handle.run('pong')).resolves.toBe(true);
      expect('tags' in handle).toBe(false);
      expect('invalidates' in handle).toBe(false);
    });

    it('omits args for zero-arg actions on run', async () => {
      const exportAll = defineAction({
        handler: async (): Promise<string> => 'csv-data',
      });

      const handle = testDefinition(exportAll);
      expectTypeOf(handle).toEqualTypeOf<ActionTestHandle<void, string>>();

      await expect(handle.run()).resolves.toBe('csv-data');
      expect('tags' in handle).toBe(false);
      expect('invalidates' in handle).toBe(false);
    });
  });

  describe('cache-free execution, Subscribable bridging, and AbortSignal', () => {
    it('runs the real handler cache-free on every call even when provideGyroTesting is configured', async () => {
      let count = 0;
      const counter = defineQuery({
        handler: async () => ++count,
      });

      TestBed.configureTestingModule({ providers: [provideGyroTesting()] });

      const handle = testDefinition(counter);
      await expect(handle.run()).resolves.toBe(1);
      await expect(handle.run()).resolves.toBe(2);
    });

    it('supplies a fresh non-aborted AbortSignal when options.signal is omitted', async () => {
      const receivedSignals: AbortSignal[] = [];
      const q = defineQuery({
        handler: async (_args: unknown, ctx) => {
          receivedSignals.push(ctx.signal);
          return 'ok';
        },
      });

      const handle = testDefinition(q);
      await handle.run();
      await handle.run();

      expect(receivedSignals).toHaveLength(2);
      expect(receivedSignals[0]).toBeInstanceOf(AbortSignal);
      expect(receivedSignals[1]).toBeInstanceOf(AbortSignal);
      expect(receivedSignals[0].aborted).toBe(false);
      expect(receivedSignals[1].aborted).toBe(false);
      expect(receivedSignals[0]).not.toBe(receivedSignals[1]);
    });

    it('forwards an explicit AbortSignal for both zero-arg and typed-arg definitions', async () => {
      const zeroArgSignals: AbortSignal[] = [];
      const zeroArg = defineAction({
        handler: async (_args: unknown, ctx) => {
          zeroArgSignals.push(ctx.signal);
          return 'done';
        },
      });

      const typedArgSignals: AbortSignal[] = [];
      const typedArg = defineQuery({
        handler: async (id: string, ctx) => {
          typedArgSignals.push(ctx.signal);
          return id;
        },
      });

      const ac1 = new AbortController();
      const ac2 = new AbortController();
      const opts1: DefinitionRunOptions = { signal: ac1.signal };
      const opts2: DefinitionRunOptions = { signal: ac2.signal };

      await testDefinition(zeroArg).run(opts1);
      await testDefinition(typedArg).run('abc', opts2);

      expect(zeroArgSignals[0]).toBe(ac1.signal);
      expect(typedArgSignals[0]).toBe(ac2.signal);
    });

    it('does not confuse a typed arg object containing a non-AbortSignal signal property with options', async () => {
      const received: { args: { signal: string }; signal: AbortSignal }[] = [];
      const trafficLight = defineQuery({
        handler: async (args: { signal: string }, ctx) => {
          received.push({ args, signal: ctx.signal });
          return args.signal;
        },
      });

      const handle = testDefinition(trafficLight);
      await expect(handle.run({ signal: 'green' })).resolves.toBe('green');
      expect(received[0].args).toEqual({ signal: 'green' });
      expect(received[0].signal).toBeInstanceOf(AbortSignal);
    });

    it('bridges Subscribable return values and unsubscribes when the supplied signal aborts', async () => {
      const stream = controlledSubscribable<Item>();
      const query = defineQuery({
        handler: () => stream.subscribable,
      });

      const ac = new AbortController();
      const handle = testDefinition(query);
      const promise = handle.run({ signal: ac.signal });

      expect(stream.subscribe).toHaveBeenCalledTimes(1);
      expect(stream.unsubscribe).not.toHaveBeenCalled();

      const abortReason = new Error('cancelled');
      ac.abort(abortReason);

      await expect(promise).rejects.toBe(abortReason);
      expect(stream.unsubscribe).toHaveBeenCalledTimes(1);
    });
  });

  describe('Standard Schema validation', () => {
    it('resolves with the validated and transformed schema output on success', async () => {
      const ItemWire = type({
        id: 'string',
        count: 'string.numeric.parse',
      });

      const getSummary = defineQuery({
        handler: async (id: string) => ({ id, count: '42' }),
        schema: ItemWire,
      });

      const handle = testDefinition(getSummary);
      expectTypeOf(handle).toEqualTypeOf<QueryTestHandle<string, { id: string; count: number }>>();

      const result = await handle.run('abc');
      expect(result).toEqual({ id: 'abc', count: 42 });
    });

    it('rejects with SchemaValidationError when the handler result fails schema validation', async () => {
      const ItemSchema = type({
        id: 'string',
        name: 'string',
      });

      const badMutation = defineMutation({
        handler: async () => ({ id: 123, name: null }),
        schema: ItemSchema,
      });

      const handle = testDefinition(badMutation);

      await expect(handle.run()).rejects.toBeInstanceOf(SchemaValidationError);
      try {
        await handle.run();
        expect.unreachable('Expected SchemaValidationError');
      } catch (err) {
        expect(err).toBeInstanceOf(SchemaValidationError);
        if (err instanceof SchemaValidationError) {
          expect(err.issues.length).toBeGreaterThan(0);
        }
      }
    });
  });
});
