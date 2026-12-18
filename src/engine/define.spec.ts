import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  defineMutation,
  definePaginatedQuery,
  defineQuery,
  defineTag,
  type PaginatedFetchContext,
  type Tag,
} from './define';
import { api, taskTags } from '../domain/api';
import type { Task, TaskListResponse, TaskSummary } from '../domain/task';

describe('authoring surface (defineTag, defineQuery, defineMutation)', () => {
  it('creates static and parameterized tags with inferred types', () => {
    const staticTag = defineTag('items');
    const byIdTag = defineTag((id: string) => `item:${id}` as const);

    expect(staticTag()).toBe('items');
    expect(byIdTag('42')).toBe('item:42');

    expectTypeOf(staticTag()).toEqualTypeOf<Tag<'items'>>();
    expectTypeOf(byIdTag('42')).toEqualTypeOf<Tag<`item:${string}`>>();
  });

  it('infers query and mutation argument and return types without manual annotations', () => {
    const sampleQuery = defineQuery({
      key: 'sample.byId',
      tags: (args) => [taskTags.byId(args.id)],
      fetch: async (args: { id: string }) => ({ id: args.id, label: 'ok' }),
    });

    const sampleNoArgQuery = defineQuery({
      key: 'sample.count',
      tags: [taskTags.summary()],
      fetch: async () => 42,
    });

    const sampleMutation = defineMutation({
      key: 'sample.rename',
      invalidates: (args, result) => [taskTags.byId(args.id), taskTags.byStatus(result.status)],
      mutate: async (args: { id: string; title: string }) => ({
        id: args.id,
        title: args.title,
        status: 'open' as const,
      }),
    });

    expect(sampleQuery.kind).toBe('query');
    expect(sampleQuery.resolveTags({ id: 'task-1' })).toEqual(['task:task-1']);
    expect(sampleNoArgQuery.resolveTags(undefined)).toEqual(['tasks:summary']);
    expect(
      sampleMutation.resolveInvalidates(
        { id: 'task-1', title: 'Renamed' },
        { id: 'task-1', title: 'Renamed', status: 'open' },
      ),
    ).toEqual(['task:task-1', 'tasks:status:open']);

    expectTypeOf(sampleQuery.fetch).returns.resolves.toEqualTypeOf<{ id: string; label: string }>();
    expectTypeOf(sampleNoArgQuery.fetch).returns.resolves.toEqualTypeOf<number>();
    expectTypeOf(sampleMutation.mutate).returns.resolves.toEqualTypeOf<{
      id: string;
      title: string;
      status: 'open';
    }>();
  });

  it('exposes the typed task-tracker domain api object', () => {
    expect(taskTags.all()).toBe('tasks');
    expect(taskTags.byId('task-1')).toBe('task:task-1');
    expect(taskTags.byStatus('open')).toBe('tasks:status:open');

    expect(api.tasks.list.resolveTags({ status: 'open' })).toEqual([
      'tasks',
      'tasks:status:open',
    ]);
    expect(api.tasks.listFiltered.resolveTags({ status: 'open' })).toEqual(['tasks:status:open']);
    expect(api.tasks.listFiltered.resolveTags({})).toEqual(['tasks']);
    expect(api.tasks.byId.resolveTags({ id: 'task-2' })).toEqual(['task:task-2']);
    expect(api.tasks.summary.resolveTags(undefined)).toEqual(['tasks:summary']);

    expect(
      api.tasks.update.resolveInvalidates(
        { id: 'task-1', title: 'Renamed' },
        {
          id: 'task-1',
          title: 'Renamed',
          status: 'open',
          updatedAt: '2026-01-01T10:00:00.000Z',
          version: 2,
        },
      ),
    ).toEqual(['task:task-1', 'tasks', 'tasks:status:open', 'tasks:summary']);

    expect(
      api.tasks.update.resolveInvalidates(
        { id: 'task-1', status: 'done' },
        {
          id: 'task-1',
          title: 'Renamed',
          status: 'done',
          updatedAt: '2026-01-01T10:00:00.000Z',
          version: 2,
        },
      ),
    ).toEqual(['task:task-1', 'tasks', 'tasks:status:open', 'tasks:status:done', 'tasks:summary']);

    expectTypeOf(api.tasks.list.fetch).returns.resolves.toEqualTypeOf<TaskListResponse>();
    expectTypeOf(api.tasks.byId.fetch).returns.resolves.toEqualTypeOf<Task>();
    expectTypeOf(api.tasks.summary.fetch).returns.resolves.toEqualTypeOf<TaskSummary>();
    expectTypeOf(api.tasks.create.mutate).returns.resolves.toEqualTypeOf<Task>();
    expectTypeOf(api.tasks.update.mutate).returns.resolves.toEqualTypeOf<Task>();
  });

  it('infers optimistic and rollback hook types on defineMutation without manual annotations', () => {
    const optimisticRename = defineMutation({
      key: 'sample.optimisticRename',
      optimistic: (args, store) => {
        const previous = store.getQueryData(api.tasks.byId, { id: args.id });
        store.setQueryData(api.tasks.byId, { id: args.id }, (prev) =>
          prev ? { ...prev, title: args.title } : prev,
        );
        return { previousTitle: previous?.title };
      },
      rollback: (args, error, context, store) => {
        expectTypeOf(args).toEqualTypeOf<{ id: string; title: string }>();
        expectTypeOf(error).toEqualTypeOf<unknown>();
        expectTypeOf(context).toEqualTypeOf<{ previousTitle: string | undefined }>();
        if (context.previousTitle) {
          store.setQueryData(api.tasks.byId, { id: args.id }, (prev) =>
            prev ? { ...prev, title: context.previousTitle! } : prev,
          );
        }
      },
      invalidates: (args) => [taskTags.byId(args.id)],
      mutate: async (args: { id: string; title: string }) => ({
        id: args.id,
        title: args.title,
        status: 'open' as const,
      }),
    });

    expect(optimisticRename.kind).toBe('mutation');
    expect(typeof optimisticRename.optimistic).toBe('function');
    expect(typeof optimisticRename.rollback).toBe('function');
  });

  it('infers paginated query args, item, cursor, and page types without manual annotations', () => {
    const sampleFeed = definePaginatedQuery({
      key: 'sample.feed',
      tags: (args) => (args.status ? [taskTags.byStatus(args.status)] : [taskTags.all()]),
      fetchPage: async (
        args: { status?: 'open' | 'done'; limit?: number },
        ctx: PaginatedFetchContext,
      ) => ({
        items: [{ id: '1', title: 'First', status: args.status ?? ('open' as const) }],
        nextCursor: ctx.cursor ? null : '1',
      }),
      getItems: (page) => page.items,
      getNextCursor: (page) => page.nextCursor,
      getItemId: (item) => item.id,
    });

    expect(sampleFeed.kind).toBe('paginatedQuery');
    expect(sampleFeed.resolveTags({ status: 'open', limit: 2 })).toEqual(['tasks:status:open']);
    expect(sampleFeed.resolveTags({ limit: 2 })).toEqual(['tasks']);
    expect(api.tasks.feed.kind).toBe('paginatedQuery');
    expect(api.tasks.feed.resolveTags({ limit: 2 })).toEqual(['tasks']);
    expect(api.tasks.feed.resolveTags({ status: 'open', limit: 2 })).toEqual([
      'tasks',
      'tasks:status:open',
    ]);

    expectTypeOf(sampleFeed.getItems).returns.toEqualTypeOf<
      readonly { id: string; title: string; status: 'open' | 'done' }[]
    >();
    expectTypeOf(api.tasks.feed.getItems).returns.toEqualTypeOf<readonly Task[]>();
    expectTypeOf(api.tasks.feed.fetchPage).returns.resolves.toEqualTypeOf<TaskListResponse>();
  });
});
