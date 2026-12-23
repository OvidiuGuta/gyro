import type { Signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { type } from 'arktype';
import { injectPaginatedQuery } from './inject-paginated-query';
import { injectQuery } from './inject-query';
import { definePaginatedQuery, type PaginatedQueryDefinition } from './paginated-query';
import { settled } from './spec-helpers';
import { defineTag, invalidationOnly } from './tag';

interface Row {
  readonly id: string;
}
interface RowPage {
  readonly items: Row[];
  readonly total: number;
}
type Status = 'open' | 'done';

const rows = (count: number): Row[] =>
  Array.from({ length: count }, (_value, index) => ({ id: String(index) }));

describe('definePaginatedQuery', () => {
  it('infers args, item, Page and Page Result for skip/take', () => {
    const query = definePaginatedQuery({
      firstPage: { skip: 0, take: 20 },
      handler: async (_status: Status | undefined, { page }) => {
        expectTypeOf(page).toEqualTypeOf<{ skip: number; take: number }>();
        return { items: rows(page.take), total: 40 };
      },
      items: (result) => result.items,
      nextPage: (result, { skip, take }) =>
        result.items.length < take ? undefined : { skip: skip + take, take },
      itemId: (row) => row.id,
    });

    expectTypeOf(query).toEqualTypeOf<
      PaginatedQueryDefinition<
        Status | undefined,
        Row,
        { skip: number; take: number },
        { items: Row[]; total: number }
      >
    >();
  });

  it('infers a page number and a bare array, with no args', async () => {
    const query = definePaginatedQuery({
      firstPage: 1,
      handler: async (_args, { page }) => rows(page),
      items: (result) => result,
      nextPage: (result, page) => (result.length === 0 ? null : page + 1),
    });
    expectTypeOf(query).toEqualTypeOf<PaginatedQueryDefinition<void, Row, number, Row[]>>();

    const ref = TestBed.runInInjectionContext(() => injectPaginatedQuery(query));
    expectTypeOf(ref.data).toEqualTypeOf<Signal<Row[] | undefined>>();
    expectTypeOf(ref.lastResult).toEqualTypeOf<Signal<Row[] | undefined>>();
    TestBed.tick();
    await settled();
    expect(ref.data()).toEqual(rows(1));
  });

  it('infers a cursor whose first Page is undefined', () => {
    const query = definePaginatedQuery({
      // The cast says what a later cursor is, as the first one is missing.
      firstPage: undefined as string | undefined,
      handler: async (_args: void, { page }) => ({
        rows: rows(1),
        cursor: page ? null : 'next',
      }),
      items: (result) => result.rows,
      nextPage: (result) => result.cursor,
    });

    expectTypeOf(query).toEqualTypeOf<
      PaginatedQueryDefinition<
        void,
        Row,
        string | undefined,
        { rows: Row[]; cursor: string | null }
      >
    >();
  });

  it("infers items and the Page Result from the schema's output", () => {
    const query = definePaginatedQuery(() => ({
      firstPage: 1,
      handler: async (_id: string): Promise<unknown> => ({ items: rows(1), total: 1 }),
      schema: type({ items: type({ id: 'string' }).array(), total: 'number' }),
      items: (result) => result.items,
      nextPage: (_result, page) => page + 1,
    }));

    expectTypeOf(query).toEqualTypeOf<
      PaginatedQueryDefinition<
        string,
        { id: string },
        number,
        { items: { id: string }[]; total: number }
      >
    >();
  });

  it('checks a Typed Tag against items inferred from a handler that reads the Page', () => {
    const rowsTag = defineTag<Row[]>('rows');
    const rowTag = defineTag<Row>('row');
    const query = definePaginatedQuery(() => ({
      firstPage: 1,
      tags: [rowsTag()],
      handler: async (_args, { page }) => rows(page),
      items: (result) => result,
      nextPage: () => undefined,
    }));
    // @ts-expect-error the tag declares one `Row`, and this query caches a `Row[]`
    definePaginatedQuery(() => ({
      firstPage: 1,
      tags: [rowTag()],
      handler: async (_args, { page }) => rows(page),
      items: (result) => result,
      nextPage: () => undefined,
    }));

    expectTypeOf(query).toEqualTypeOf<PaginatedQueryDefinition<void, Row, number, Row[]>>();
    expect(query.setup().tags()).toEqual(['rows']);
  });

  it('takes the tags a query caching the list of items takes, and resolves them from the args', () => {
    const rowsTag = defineTag<Row[]>('rows');
    const pageTag = defineTag<RowPage>('page');
    const base = {
      firstPage: 1,
      handler: async (_status: Status): Promise<RowPage> => ({ items: rows(1), total: 1 }),
      items: (result: RowPage) => result.items,
      nextPage: () => undefined,
    };

    const query = definePaginatedQuery({
      ...base,
      tags: (status) => [rowsTag(), defineTag(`rows:${status}`)(), invalidationOnly(pageTag())],
    });
    // @ts-expect-error the tag declares a `RowPage`, and this query caches a `Row[]`
    definePaginatedQuery({ ...base, tags: [pageTag()] });

    expect(query.setup().tags('open')).toEqual(['rows', 'rows:open', invalidationOnly(pageTag())]);
  });

  it('rejects a nextPage of another type than the first Page, and reading it with injectQuery', () => {
    const base = {
      firstPage: { skip: 0, take: 20 },
      handler: async () => rows(1),
      items: (result: Row[]) => result,
    };
    // @ts-expect-error a page number is not a `{ skip, take }`
    definePaginatedQuery({ ...base, nextPage: () => 2 });
    definePaginatedQuery({
      firstPage: 1,
      handler: async () => rows(1),
      items: (result) => result,
      // @ts-expect-error nor is a string a page number
      nextPage: (_result, page) => String(page + 1),
    });

    const query = definePaginatedQuery({ ...base, nextPage: () => undefined });
    // Never called: only its types matter.
    const readsAsPlainQuery = () => {
      // @ts-expect-error a paginated query is read with `injectPaginatedQuery`
      injectQuery(query);
    };
    expect(readsAsPlainQuery).toBeTypeOf('function');
  });
});
