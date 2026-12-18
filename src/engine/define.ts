declare const TAG_BRAND: unique symbol;

export type Tag<K extends string = string> = K & {
  readonly [TAG_BRAND]?: K;
};

export type TagResolver<TArgs> = readonly Tag[] | ((args: NoInfer<TArgs>) => readonly Tag[]);

export interface QueryFetchContext {
  readonly signal: AbortSignal;
}

export interface QueryConfig<TArgs, TData> {
  readonly key: string;
  readonly tags?: TagResolver<TArgs>;
  readonly pollIntervalMs?: number;
  readonly fetch: (args: TArgs, ctx: QueryFetchContext) => Promise<TData>;
}

export interface QueryDefinition<TArgs = void, TData = unknown> {
  readonly kind: 'query';
  readonly key: string;
  readonly pollIntervalMs?: number;
  readonly fetch: (args: TArgs, ctx: QueryFetchContext) => Promise<TData>;
  resolveTags(args: TArgs): readonly Tag[];
}

export interface PaginatedFetchContext<TCursor = string> extends QueryFetchContext {
  readonly cursor: TCursor | undefined;
}

export interface PaginatedQueryConfig<TArgs, TItem, TCursor = string, TPage = unknown> {
  readonly key: string;
  readonly tags?: TagResolver<TArgs>;
  readonly initialCursor?: TCursor;
  readonly fetchPage: (
    args: TArgs,
    ctx: PaginatedFetchContext<NoInfer<TCursor>>,
  ) => Promise<TPage>;
  readonly getItems: (page: NoInfer<TPage>) => readonly TItem[];
  readonly getNextCursor: (page: NoInfer<TPage>) => TCursor | null | undefined;
  readonly getItemId?: (item: NoInfer<TItem>) => string;
}

export interface PaginatedQueryDefinition<
  TArgs = void,
  TItem = unknown,
  TCursor = string,
  TPage = unknown,
> {
  readonly kind: 'paginatedQuery';
  readonly key: string;
  readonly initialCursor?: TCursor;
  readonly fetchPage: (
    args: TArgs,
    ctx: PaginatedFetchContext<TCursor>,
  ) => Promise<TPage>;
  readonly getItems: (page: TPage) => readonly TItem[];
  readonly getNextCursor: (page: TPage) => TCursor | null | undefined;
  readonly getItemId?: (item: TItem) => string;
  resolveTags(args: TArgs): readonly Tag[];
}

export type QueryDataUpdater<TData> = TData | ((prev: TData | undefined) => TData | undefined);

export interface OptimisticStore {
  getQueryData<TData>(def: QueryDefinition<void, TData>): TData | undefined;
  getQueryData<TArgs, TData>(def: QueryDefinition<TArgs, TData>, args: TArgs): TData | undefined;
  setQueryData<TData>(def: QueryDefinition<void, TData>, updater: QueryDataUpdater<TData>): void;
  setQueryData<TArgs, TData>(
    def: QueryDefinition<TArgs, TData>,
    args: TArgs,
    updater: QueryDataUpdater<TData>,
  ): void;
}

export type InvalidateResolver<TArgs, TResult> =
  | readonly Tag[]
  | ((args: NoInfer<TArgs>, result: NoInfer<TResult>) => readonly Tag[]);

export interface MutationConfig<TArgs, TResult, TContext = void> {
  readonly key: string;
  readonly invalidates?: InvalidateResolver<TArgs, TResult>;
  readonly optimistic?: (args: NoInfer<TArgs>, store: OptimisticStore) => TContext;
  readonly rollback?: (
    args: NoInfer<TArgs>,
    error: unknown,
    context: NoInfer<TContext>,
    store: OptimisticStore,
  ) => void;
  readonly mutate: (args: TArgs) => Promise<TResult>;
}

export interface MutationDefinition<TArgs = void, TResult = unknown, TContext = void> {
  readonly kind: 'mutation';
  readonly key: string;
  readonly mutate: (args: TArgs) => Promise<TResult>;
  readonly optimistic?: (args: TArgs, store: OptimisticStore) => TContext;
  readonly rollback?: (
    args: TArgs,
    error: unknown,
    context: TContext,
    store: OptimisticStore,
  ) => void;
  resolveInvalidates(args: TArgs, result: TResult): readonly Tag[];
}

export function defineTag<const K extends string>(name: K): () => Tag<K>;
export function defineTag<TArgs extends unknown[], K extends string>(
  factory: (...args: TArgs) => K,
): (...args: TArgs) => Tag<K>;
export function defineTag(
  nameOrFactory: string | ((...args: unknown[]) => string),
): (...args: unknown[]) => Tag {
  if (typeof nameOrFactory === 'string') {
    return () => nameOrFactory as Tag;
  }
  return (...args: unknown[]) => nameOrFactory(...args) as Tag;
}

export function defineQuery<TArgs, TData>(
  config: QueryConfig<TArgs, TData>,
): QueryDefinition<unknown extends TArgs ? void : TArgs, TData> {
  return {
    kind: 'query',
    key: config.key,
    pollIntervalMs: config.pollIntervalMs,
    fetch: config.fetch as QueryDefinition<unknown extends TArgs ? void : TArgs, TData>['fetch'],
    resolveTags(args: unknown extends TArgs ? void : TArgs): readonly Tag[] {
      if (!config.tags) {
        return [];
      }
      return typeof config.tags === 'function' ? config.tags(args as TArgs) : config.tags;
    },
  };
}

export function definePaginatedQuery<TArgs, TItem, TCursor = string, TPage = unknown>(
  config: PaginatedQueryConfig<TArgs, TItem, TCursor, TPage>,
): PaginatedQueryDefinition<unknown extends TArgs ? void : TArgs, TItem, TCursor, TPage> {
  type ResolvedArgs = unknown extends TArgs ? void : TArgs;
  return {
    kind: 'paginatedQuery',
    key: config.key,
    initialCursor: config.initialCursor,
    fetchPage: config.fetchPage as PaginatedQueryDefinition<
      ResolvedArgs,
      TItem,
      TCursor,
      TPage
    >['fetchPage'],
    getItems: config.getItems,
    getNextCursor: config.getNextCursor,
    getItemId: config.getItemId,
    resolveTags(args: ResolvedArgs): readonly Tag[] {
      if (!config.tags) {
        return [];
      }
      return typeof config.tags === 'function' ? config.tags(args as TArgs) : config.tags;
    },
  };
}

export function defineMutation<TArgs = void, TResult = unknown, TContext = void>(
  config: MutationConfig<TArgs, TResult, TContext>,
): MutationDefinition<unknown extends TArgs ? void : TArgs, TResult, TContext> {
  return {
    kind: 'mutation',
    key: config.key,
    mutate: config.mutate as MutationDefinition<
      unknown extends TArgs ? void : TArgs,
      TResult,
      TContext
    >['mutate'],
    optimistic: config.optimistic as MutationDefinition<
      unknown extends TArgs ? void : TArgs,
      TResult,
      TContext
    >['optimistic'],
    rollback: config.rollback as MutationDefinition<
      unknown extends TArgs ? void : TArgs,
      TResult,
      TContext
    >['rollback'],
    resolveInvalidates(
      args: unknown extends TArgs ? void : TArgs,
      result: TResult,
    ): readonly Tag[] {
      if (!config.invalidates) {
        return [];
      }
      return typeof config.invalidates === 'function'
        ? config.invalidates(args as TArgs, result)
        : config.invalidates;
    },
  };
}
