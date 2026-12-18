export type SignalListener<T> = (value: T) => void;

export interface Signal<T> {
  (): T;
  subscribe(listener: SignalListener<T>): () => void;
}

export interface WritableSignal<T> extends Signal<T> {
  set(next: T): void;
  update(updater: (prev: T) => T): void;
}

export function createSignal<T>(initialValue: T): WritableSignal<T> {
  let value = initialValue;
  const listeners = new Set<SignalListener<T>>();

  const signal = (() => value) as WritableSignal<T>;

  signal.set = (next: T): void => {
    if (Object.is(value, next)) {
      return;
    }
    value = next;
    for (const listener of Array.from(listeners)) {
      listener(value);
    }
  };

  signal.update = (updater: (prev: T) => T): void => {
    signal.set(updater(value));
  };

  signal.subscribe = (listener: SignalListener<T>): (() => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };

  return signal;
}
