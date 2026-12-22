import { canonicalArgsKey, createTestCall } from './test-call';

describe('TestCall', () => {
  it('exposes args, signal, and live aborted state', () => {
    const controller = new AbortController();
    const { call } = createTestCall({ id: '1' }, controller.signal);

    expect(call.args).toEqual({ id: '1' });
    expect(call.signal).toBe(controller.signal);
    expect(call.aborted).toBe(false);

    controller.abort();
    expect(call.aborted).toBe(true);
  });

  it('resolves the promise on flush and throws on any second settlement', async () => {
    const controller = new AbortController();
    const { call, promise } = createTestCall<string, number>('a', controller.signal);

    expect(call.flush(42)).toBeUndefined();
    await expect(promise).resolves.toBe(42);

    expect(() => call.flush(99)).toThrow();
    expect(() => call.error(new Error('late'))).toThrow();
  });

  it('rejects the promise on error and throws on any second settlement', async () => {
    const controller = new AbortController();
    const { call, promise } = createTestCall<string, number>('a', controller.signal);
    const boom = new Error('boom');

    expect(call.error(boom)).toBeUndefined();
    await expect(promise).rejects.toBe(boom);

    expect(() => call.error(new Error('again'))).toThrow();
    expect(() => call.flush(1)).toThrow();
  });
});

describe('canonicalArgsKey', () => {
  it('normalizes key order (including nested objects) and ignores undefined fields', () => {
    expect(canonicalArgsKey({ b: 2, a: 1 })).toBe(canonicalArgsKey({ a: 1, b: 2 }));
    expect(canonicalArgsKey({ a: { y: 2, x: 1 }, b: undefined })).toBe(
      canonicalArgsKey({ a: { x: 1, y: 2 } }),
    );
  });

  it('distinguishes primitives, null, undefined, and array element order', () => {
    expect(canonicalArgsKey(undefined)).toBe('');
    expect(canonicalArgsKey(null)).toBe('null');
    expect(canonicalArgsKey([1, 2])).not.toBe(canonicalArgsKey([2, 1]));
    expect(canonicalArgsKey('1')).not.toBe(canonicalArgsKey(1));
  });
});
