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

export type InvalidateResolver<TArgs, TResult> =
  | readonly Tag[]
  | ((args: NoInfer<TArgs>, result: NoInfer<TResult>) => readonly Tag[]);

export interface MutationConfig<TArgs, TResult> {
  readonly key: string;
  readonly invalidates?: InvalidateResolver<TArgs, TResult>;
  readonly mutate: (args: TArgs) => Promise<TResult>;
}

export interface MutationDefinition<TArgs = void, TResult = unknown> {
  readonly kind: 'mutation';
  readonly key: string;
  readonly mutate: (args: TArgs) => Promise<TResult>;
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

export function defineMutation<TArgs = void, TResult = unknown>(
  config: MutationConfig<TArgs, TResult>,
): MutationDefinition<unknown extends TArgs ? void : TArgs, TResult> {
  return {
    kind: 'mutation',
    key: config.key,
    mutate: config.mutate as MutationDefinition<
      unknown extends TArgs ? void : TArgs,
      TResult
    >['mutate'],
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
