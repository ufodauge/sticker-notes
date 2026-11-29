import { roomLightAt, type Weather } from "../../core/daylight.ts";
import { createStore } from "../store.ts";

// The hour and the month on the device's clock, which alone decide the light (the 3D room's, and
// the stickers' shine on either desk), under a clear sky. It moves on by itself each minute. Debug
// builds can set another hour, another month and another sky to look at (`debug` only).

type Daylight = { readonly minutes: number; readonly month: number; readonly weather: Weather };

// what the debug menu set by hand (null: the clock's own)
type Shifted = {
  readonly minutes: number | null;
  readonly month: number | null;
  readonly weather: Weather | null;
};

const nowMinutes = () => {
  const d = new Date();
  return d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60;
};

const nowMonth = () => new Date().getMonth() + 1;

const store = createStore<Daylight>({ minutes: nowMinutes(), month: nowMonth(), weather: "clear" });
const shifts = createStore<Shifted>({ minutes: null, month: null, weather: null });

function publish(): void {
  const s = shifts.get();
  const minutes = s.minutes ?? nowMinutes();
  const month = s.month ?? nowMonth();
  const weather = s.weather ?? "clear";
  // shiny stickers anywhere (the album, the pocket, dialogs) catch the room's light: the sun this
  // month under this sky (core/daylight.ts), its side, and its warmth low in the sky
  const light = roomLightAt(minutes, month, weather);
  const root = document.documentElement.style;
  root.setProperty("--light-x", (light.sunX * light.sun).toFixed(3));
  root.setProperty("--glint", Math.max(light.sun, light.lamp * 0.8).toFixed(3));
  root.setProperty("--warm", light.warm.toFixed(3));
  const now = store.get();
  if (now.minutes !== minutes || now.month !== month || now.weather !== weather) {
    store.set({ minutes, month, weather });
  }
}

const shift = (next: Partial<Shifted>): void => {
  shifts.set({ ...shifts.get(), ...next });
  publish();
};

export const daylight = {
  subscribe: store.subscribe,
  get: store.get,
  // debug only: look at another hour, month or sky (null: the clock's again)
  shift,
  shifts: { subscribe: shifts.subscribe, get: shifts.get },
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
