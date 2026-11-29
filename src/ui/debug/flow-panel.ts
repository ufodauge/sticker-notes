import { createStore } from "../shared/store.ts";

// Whether the debug flow view is open (debug builds only; not kept across reloads).
const store = createStore(false);

export const flowPanel = {
  subscribe: store.subscribe,
  open: store.get,
  toggle: store.set,
};
