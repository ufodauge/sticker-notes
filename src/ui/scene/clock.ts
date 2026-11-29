import { roomLightAt } from "../../core/daylight.ts";
import { createStore } from "../store.ts";

// The hour on the device's clock, which alone decides the light (the 3D room's, and the stickers'
// shine on either desk). It moves on by itself each minute. Debug builds can set another hour to
// look at (`debug` only).

type Daylight = { readonly minutes: number };

const nowMinutes = () => {
  const d = new Date();
  return d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60;
};

const store = createStore<Daylight>({ minutes: nowMinutes() });
const state: { shifted: number | null } = { shifted: null };

function publish(): void {
  const minutes = state.shifted ?? nowMinutes();
  // shiny stickers anywhere (the album, the pocket, dialogs) catch the room's light: the sun this
  // month under a clear sky (core/daylight.ts), its side, and its warmth low in the sky
  const light = roomLightAt(minutes, new Date().getMonth() + 1, "clear");
  const root = document.documentElement.style;
  root.setProperty("--light-x", (light.sunX * light.sun).toFixed(3));
  root.setProperty("--glint", Math.max(light.sun, light.lamp * 0.8).toFixed(3));
  root.setProperty("--warm", light.warm.toFixed(3));
  store.set({ minutes });
}

export const daylight = {
  subscribe: store.subscribe,
  get: store.get,
  // debug only: look at another hour (null: the clock again)
  shift: (minutes: number | null): void => {
    state.shifted = minutes;
    publish();
  },
  shifted: (): number | null => state.shifted,
};

export function followClock(signal: AbortSignal): void {
  const timer: { id: ReturnType<typeof setTimeout> | undefined } = { id: undefined };
  const tick = () => {
    publish();
    timer.id = setTimeout(tick, (60 - new Date().getSeconds()) * 1000);
  };
  signal.addEventListener("abort", () => clearTimeout(timer.id), { once: true });
  tick();
}
