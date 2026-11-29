import { settings } from "../data/sticker-store.ts";
import { createStore } from "./store.ts";

// Whether the album makes its paper sounds: on unless turned off in the menu.

const store = createStore(true);

void settings
  .get("sound")
  .then((on) => {
    if (on !== null) store.set(on);
  })
  .catch(() => {});

export const soundPref = {
  subscribe: store.subscribe,
  get: store.get,
  set: (on: boolean): void => {
    store.set(on);
    void settings.set("sound", on).catch(() => {});
  },
};
