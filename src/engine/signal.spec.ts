import { describe, expect, it, vi } from 'vitest';
import { createSignal } from './signal';

describe('createSignal', () => {
  it('stores initial value, notifies subscribers on change, and ignores identical writes', () => {
    const count = createSignal(0);
    const listener = vi.fn();

    expect(count()).toBe(0);

    const unsubscribe = count.subscribe(listener);
    count.set(0);
    expect(listener).not.toHaveBeenCalled();

    count.set(1);
    expect(count()).toBe(1);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenLastCalledWith(1);

    count.update((prev) => prev + 4);
    expect(count()).toBe(5);
    expect(listener).toHaveBeenCalledTimes(2);
    expect(listener).toHaveBeenLastCalledWith(5);

    unsubscribe();
    count.set(6);
    expect(count()).toBe(6);
    expect(listener).toHaveBeenCalledTimes(2);
  });
});
