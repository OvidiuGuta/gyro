import { ɵcanonicalArgsKey } from 'ng-gyro';
import { createTestCall } from './test-call';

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

  it('exposes the Page of a paginated call, which may be undefined for a first cursor', () => {
    const { signal } = new AbortController();

    expect(createTestCall('open', signal, { skip: 20, take: 20 }).call.page).toEqual({
      skip: 20,
      take: 20,
    });
    expect(createTestCall('open', signal, undefined).call.page).toBeUndefined();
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

describe('ɵcanonicalArgsKey', () => {
  it('normalizes key order (including nested objects) and ignores undefined fields', () => {
    expect(ɵcanonicalArgsKey({ b: 2, a: 1 })).toBe(ɵcanonicalArgsKey({ a: 1, b: 2 }));
    expect(ɵcanonicalArgsKey({ a: { y: 2, x: 1 }, b: undefined })).toBe(
      ɵcanonicalArgsKey({ a: { x: 1, y: 2 } }),
    );
  });

  it('distinguishes primitives, null, undefined, and array element order', () => {
    expect(ɵcanonicalArgsKey(undefined)).toBe('');
    expect(ɵcanonicalArgsKey(null)).toBe('null');
    expect(ɵcanonicalArgsKey([1, 2])).not.toBe(ɵcanonicalArgsKey([2, 1]));
    expect(ɵcanonicalArgsKey('1')).not.toBe(ɵcanonicalArgsKey(1));
  });
});
