/** Predicate matching a pending call's arguments. */
export type MatchPredicate<TArgs> = (args: TArgs) => boolean;

/** An intercepted pending call held open until flushed or failed by the test. */
export interface TestCall<TArgs, TData> {
  readonly args: TArgs;
  readonly signal: AbortSignal;
  readonly aborted: boolean;
  flush(data: TData): void;
  error(err: unknown): void;
}

/** Creates an unsettled `TestCall` paired with the promise returned to `QueryEngine`. */
export function createTestCall<TArgs, TData>(
  args: TArgs,
  signal: AbortSignal,
): { readonly call: TestCall<TArgs, TData>; readonly promise: Promise<TData> } {
  // Safe: the Promise executor runs synchronously, so `resolve` and `reject` are assigned before return.
  let resolve!: (value: TData) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<TData>((res, rej) => {
    resolve = res;
    reject = rej;
  });

  let settled = false;
  const assertUnsettled = (action: 'flush' | 'fail'): void => {
    if (settled) {
      throw new Error(`Cannot ${action} a TestCall that has already been settled.`);
    }
    settled = true;
  };

  const call: TestCall<TArgs, TData> = {
    args,
    signal,
    get aborted(): boolean {
      return signal.aborted;
    },
    flush(data: TData): void {
      assertUnsettled('flush');
      resolve(data);
    },
    error(err: unknown): void {
      assertUnsettled('fail');
      reject(err);
    },
  };

  return { call, promise };
}

/**
 * Serializes JSON-like args to a canonical key: object keys sorted, `undefined` fields dropped.
 * Matches `QueryEngine`'s args key serialization; `undefined` args give the empty key.
 */
export function canonicalArgsKey(args: unknown): string {
  return (
    JSON.stringify(args, (_key, value: unknown) =>
      typeof value === 'object' && value !== null && !Array.isArray(value)
        ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)))
        : value,
    ) ?? ''
  );
}
