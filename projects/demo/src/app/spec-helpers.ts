/**
 * Stands in for the browser's `IntersectionObserver`, which jsdom does not have. `setInView` says
 * whether the watched elements are in view, and as in a browser an observer hears of it only when
 * that is news to it: at first, and then on each change. Undo it with `vi.unstubAllGlobals()`.
 */
export function stubIntersectionObserver() {
  const watching = new Set<FakeObserver>();
  class FakeObserver {
    lastInView: boolean | undefined;
    constructor(readonly callback: (entries: { isIntersecting: boolean }[]) => void) {}
    observe() {
      watching.add(this);
    }
    disconnect() {
      watching.delete(this);
    }
  }
  vi.stubGlobal('IntersectionObserver', FakeObserver);
  return {
    isWatching: () => watching.size > 0,
    setInView: (inView: boolean) => {
      for (const observer of watching) {
        if (observer.lastInView === inView) continue;
        observer.lastInView = inView;
        observer.callback([{ isIntersecting: inView }]);
      }
    },
  };
}
