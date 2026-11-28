import { settings } from "../data/sticker-store.ts";
import { hasWebGL } from "../data/platform.ts";
import { testFlag } from "../data/test-flags.ts";
import { DEBUG_BUILD } from "./debug-build.ts";

// Which desk the album lies on: the 3D one (the room), or the flat 2D one for a device that
// cannot draw the room (no WebGL) or was found too slow to, even drawn lighter (remembered, so
// later visits start flat at once). `?room` and `?flat` choose one outright (the room chosen so
// is never left for the flat desk).

export type Desk = "room" | "flat";

type Listener = () => void;
const state: { desk: Desk | null; forced: boolean; listeners: Set<Listener> } = {
  desk: null,
  forced: false,
  listeners: new Set(),
};

function publish(desk: Desk): void {
  if (state.desk === desk) return;
  state.desk = desk;
  state.listeners.forEach((l) => l());
}

export const deskChoice = {
  subscribe: (l: Listener): (() => void) => {
    state.listeners.add(l);
    return () => state.listeners.delete(l);
  },
  // null until it is known
  get: (): Desk | null => state.desk,
  // the room drew too slowly even lighter: the flat desk, from now on (unless the address chose
  // the room)
  tooSlow: (): void => {
    if (state.forced) return;
    publish("flat");
    void settings.set("flatDesk", true).catch(() => {});
  },
  // whether the address chose it (the room then stays, however slow)
  forced: (): boolean => state.forced,
};

export function chooseDesk(search: string): void {
  const asked = new URLSearchParams(search);
  if (asked.has("room")) {
    state.forced = true;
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
