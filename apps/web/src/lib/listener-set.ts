/** The listeners of a store kept in memory by a module (read with useSyncExternalStore): tell them all of a change. */
export function createListenerSet(): {
  emit: () => void;
  subscribe: (listener: () => void) => () => void;
} {
  const listeners = new Set<() => void>();
  return {
    emit() {
      for (const listener of listeners) {
        listener();
      }
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
