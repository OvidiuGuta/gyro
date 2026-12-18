import type { StandardSchemaV1 } from './standard-schema';

/** A query result that failed its `schema`. `issues` are the schema's, as Standard Schema reports them. */
export class SchemaValidationError extends Error {
  override readonly name = 'SchemaValidationError';

  constructor(readonly issues: readonly StandardSchemaV1.Issue[]) {
    super(`Query result failed its schema: ${issues.map((issue) => issue.message).join('; ')}`);
  }
}

/**
 * Runs `value` through `schema`, sync or async, resolving the schema's output or rejecting with a
 * `SchemaValidationError`.
 */
export async function validate<TOutput>(
  schema: StandardSchemaV1<unknown, TOutput>,
  value: unknown,
): Promise<TOutput> {
  const result = await schema['~standard'].validate(value);
  if (result.issues) throw new SchemaValidationError(result.issues);
  return result.value;
}
