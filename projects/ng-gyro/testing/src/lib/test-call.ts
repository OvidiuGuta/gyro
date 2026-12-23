/** Predicate matching a pending call's arguments. */
export type MatchPredicate<TArgs> = (args: TArgs) => boolean;

/** An intercepted pending call held open until flushed or failed by the test. */
export interface TestCall<TArgs, TData> {
  readonly args: TArgs;
  readonly signal: AbortSignal;
  readonly aborted: boolean;
  /**
   * Answers the call. The answer shows a few microtasks later, one more for a page of a paginated
   * query, and so does the call a refresh makes for the page after it. So wait for what you expect,
   * `await vi.waitFor(() => expect(ref.data()).toEqual(...))`, or let a `setTimeout` pass before
   * checking that nothing changed. The same goes for `error`.
   */
  flush(data: TData): void;
  error(err: unknown): void;
}

/** A pending call for one page of a paginated query. `flush` takes that page's Page Result. */
export interface PaginatedTestCall<TArgs, TPage, TResult> extends TestCall<TArgs, TResult> {
  /** The Page being loaded. */
  readonly page: TPage;
}

/**
 * Creates an unsettled `TestCall` paired with the promise returned to `QueryEngine`. Only a paginated
 * query's call has a `page`; on any other it is `undefined`, and the call's public type leaves it out.
 */
export function createTestCall<TArgs, TData>(
  args: TArgs,
  signal: AbortSignal,
  page?: unknown,
): { readonly call: PaginatedTestCall<TArgs, unknown, TData>; readonly promise: Promise<TData> } {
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

  const call: PaginatedTestCall<TArgs, unknown, TData> = {
    args,
    signal,
    page,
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
