import { settings } from "../data/sticker-store.ts";
import { hasWebGL } from "../data/platform.ts";
import { testFlag } from "../data/test-flags.ts";
import { DEBUG_BUILD } from "./debug-build.ts";
import { createStore } from "./store.ts";

// Which desk the album lies on: the 3D one (the room), or the flat 2D one for a device that
// cannot draw the room (no WebGL) or was found too slow to, even drawn lighter (remembered, so
// later visits start flat at once). `?room` and `?flat` choose one outright (the room chosen so
// is never left for the flat desk).

type Desk = "room" | "flat";

// null until it is known
const store = createStore<Desk | null>(null);
// whether the address chose the desk
const address = { forced: false };

const publish = (desk: Desk): void => store.set(desk);

export const deskChoice = {
  subscribe: store.subscribe,
  get: store.get,
  // the room drew too slowly even lighter: the flat desk, from now on (unless the address chose
  // the room)
  tooSlow: (): void => {
    if (address.forced) return;
    publish("flat");
    void settings.set("flatDesk", true).catch(() => {});
  },
  // whether the address chose it (the room then stays, however slow)
  forced: (): boolean => address.forced,
};

export function chooseDesk(search: string): void {
  const asked = new URLSearchParams(search);
  if (asked.has("room")) {
    address.forced = true;
    publish("room");
    return;
  }
  // the tests of the flat desk ask for it
  if (asked.has("flat") || (DEBUG_BUILD && testFlag("flat-desk")) || !hasWebGL()) {
    publish("flat");
    return;
  }
  void settings
    .get("flatDesk")
    .catch(() => null)
    .then((flat) => publish(flat ? "flat" : "room"));
}
