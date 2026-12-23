declare const tagBrand: unique symbol;
declare const dataBrand: unique symbol;

/**
 * `TData` with every optional field required, at any depth. A list's items sit in an object, which
 * TypeScript expands only when it compares it, so a recursive type such as JSON does not expand
 * forever. The values of a `Map` or `Set` are not reached, so an extra optional field there compiles.
 */
type AllFields<TData> = TData extends readonly unknown[]
  ? { readonly items: { [TKey in keyof TData]-?: AllFields<TData[TKey]> } }
  : { [TKey in keyof TData]-?: AllFields<TData[TKey]> };

/** `TData`, and its fields all required, as an extra optional field alone is no mismatch to TypeScript. */
type ExactData<TData> = [data: TData, allFields: AllFields<TData>];

/** What a Typed Tag declares: both reads and returns `TData`, so only the exact same type matches. */
type DataBrand<TData> = (data: ExactData<TData>) => ExactData<TData>;

/**
 * A branded string naming an invalidation scope, typed or not. Built only by a `defineTag` factory
 * or `invalidationOnly`.
 * Its brand is the only one not `readonly`. This stops TypeScript from reducing the elements of
 * `[plainTag(), typedTag()]` to `Tag`, which would hide a mismatched Typed Tag from `defineQuery`.
 */
export type Tag = string & { [tagBrand]: true };

/**
 * A tag that declares the exact data its queries cache, so a Cache Update can target every entry
 * carrying it. Built only by a `defineTag` factory given a data type.
 */
export type TypedTag<TData> = string & {
  readonly [tagBrand]: true;
  readonly [dataBrand]: DataBrand<TData>;
};

/** A tag a query caching `TData` can carry: any tag that declares no data, or a `TypedTag<TData>`. */
export type QueryTag<TData> = string & {
  readonly [tagBrand]: true;
  readonly [dataBrand]?: DataBrand<TData>;
};

/**
 * Declares a tag factory. A name gives a Static Tag, `defineTag('tasks')`; a function gives a
 * Parameterized Tag whose typed arguments build the name, `defineTag((id: string) => 'task:' + id)`.
 * A data type makes it a Typed Tag that `update` can target, `defineTag<Task[]>('tasks')` or
 * `defineTag<Task, [id: string]>((id) => 'task:' + id)`. Only queries caching exactly that type can
 * carry it; a query of another shape wraps it in `invalidationOnly`.
 */
export function defineTag(name: string): () => Tag;
export function defineTag<TArgs extends unknown[]>(
  factory: (...args: TArgs) => string,
): (...args: TArgs) => Tag;
export function defineTag<TData>(name: string): () => TypedTag<TData>;
export function defineTag<TData, TArgs extends unknown[]>(
  factory: (...args: TArgs) => string,
): (...args: TArgs) => TypedTag<TData>;
export function defineTag(nameOrFactory: string | ((...args: unknown[]) => string)) {
  // The cast is the brand: these factories are where a string becomes a Tag.
  return typeof nameOrFactory === 'string'
    ? () => nameOrFactory as Tag
    : (...args: unknown[]) => nameOrFactory(...args) as Tag;
}

/** Starts an invalidation-only tag. The null character keeps it apart from any name an app gives. */
const INVALIDATION_ONLY = '\0';

/**
 * Marks a Typed Tag on a query that caches another shape, such as a join:
 * `tags: (id) => [invalidationOnly(taskTags.byId(id))]`. Invalidating the tag refetches the query,
 * while `update` on the tag skips it.
 */
export function invalidationOnly<TData>(tag: TypedTag<TData>): Tag {
  // Safe: a marked tag is still a tag, now without its data type.
  return (INVALIDATION_ONLY + tag) as Tag;
}

/** The two forms cached queries can carry `tag` in, as it is and invalidation only, given either one. */
export function bothTagForms(tag: Tag): [Tag, Tag] {
  const unmarked = tag.replace(INVALIDATION_ONLY, '');
  // Safe, both casts: adding or removing the mark leaves a tag.
  return [unmarked as Tag, (INVALIDATION_ONLY + unmarked) as Tag];
}
