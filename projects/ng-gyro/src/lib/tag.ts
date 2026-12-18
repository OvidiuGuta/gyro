declare const tagBrand: unique symbol;

/** A branded string naming an invalidation scope. Built only by a `defineTag` factory. */
export type Tag = string & { readonly [tagBrand]: true };

/**
 * Declares a tag factory. A name gives a Static Tag, `defineTag('tasks')`; a function gives a
 * Parameterized Tag whose typed arguments build the name, `defineTag((id: string) => 'task:' + id)`.
 */
export function defineTag(name: string): () => Tag;
export function defineTag<TArgs extends unknown[]>(
  factory: (...args: TArgs) => string,
): (...args: TArgs) => Tag;
export function defineTag(nameOrFactory: string | ((...args: unknown[]) => string)) {
  // The cast is the brand: these factories are the only place a string becomes a Tag.
  return typeof nameOrFactory === 'string'
    ? () => nameOrFactory as Tag
    : (...args: unknown[]) => nameOrFactory(...args) as Tag;
}
