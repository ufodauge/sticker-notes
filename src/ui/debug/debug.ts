import { settings } from "../../data/settings.ts";
import { createStore } from "../shared/store.ts";

// Debug mode: opening the app with `?debug` once turns it on (it is remembered); a bug button in
// the toolbar then opens the debug menu. In the browser console, `stickerNotesDebug.unlockAll()`
// does the same as the menu's switch.

type DebugState = { readonly on: boolean; readonly unlockAll: boolean };

const store = createStore<DebugState>({ on: false, unlockAll: false });

function publish(next: DebugState): void {
  store.set(next);
  void settings.set("debug", next).catch(() => {});
}

export const debug = {
  subscribe: store.subscribe,
  get: store.get,
  setUnlockAll: (unlockAll: boolean): void => publish({ ...store.get(), unlockAll }),
  turnOff: (): void => publish({ on: false, unlockAll: false }),
};

export async function startDebug(): Promise<void> {
  const saved = await settings.get("debug").catch(() => null);
  const asked = new URLSearchParams(location.search).has("debug");
  const value = saved ?? store.get();
  if (asked && !value.on) publish({ ...value, on: true });
  else if (saved) store.set(saved);
  Object.assign(globalThis, {
    stickerNotesDebug: {
      unlockAll: (on = true) => publish({ on: true, unlockAll: on }),
      off: debug.turnOff,
    },
  });
}
