// One value kept outside React, read with useSyncExternalStore: `subscribe` and `get` go to it as
// they are. Setting the value it already holds tells no one.

type Listener = () => void;

type Store<T> = {
  readonly subscribe: (listener: Listener) => () => void;
  readonly get: () => T;
  readonly set: (next: T) => void;
};

export function createStore<T>(initial: T): Store<T> {
  const listeners = new Set<Listener>();
  const state = { value: initial };
  return {
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    get: () => state.value,
    set: (next) => {
      if (Object.is(next, state.value)) return;
      state.value = next;
      listeners.forEach((l) => l());
    },
  };
}
