import { flushSync } from "react-dom";
import { createStore } from "../shared/store.ts";

const store = createStore(false);

export const printMode = {
  subscribe: store.subscribe,
  get: store.get,
};

export function listenForPrint(signal: AbortSignal): void {
  window.addEventListener("beforeprint", () => flushSync(() => store.set(true)), { signal });
  window.addEventListener("afterprint", () => store.set(false), { signal });
}
