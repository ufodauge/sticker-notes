// The light in the room at a time of day (minutes after midnight), in a month and a weather: the
// sun's height and bearing from where it really is (a latitude like Japan's, solar time), and from
// them every quantity the room is lit with. Each is a smooth function of the sun's height, so the
// light drifts through dawn and dusk (the sky through violet, pink and orange) rather than
// switching at sunrise. The 3D desk lights itself with all of it; the stickers' shine, on either
// desk, follows the sun, its side and its warmth (ui/shared/clock.ts).

const mix = (a: number, b: number, t: number) => a + (b - a) * t;

export const WEATHERS = ["clear", "cloudy", "rain", "snow"] as const;
export type Weather = (typeof WEATHERS)[number];

// a colour, sRGB, each 0..1
type Rgb = readonly [number, number, number];

export type Sun = {
  // how high, in radians (below 0: under the horizon)
  readonly elevation: number;
  // a unit vector toward it: x to the west (the right, looking out of a south window), y up,
  // z to the north (the window is at -z: south)
  readonly toward: readonly [number, number, number];
};

const LATITUDE = (35 * Math.PI) / 180;
const TILT = (23.44 * Math.PI) / 180;

export function sunAt(minutes: number, month: number): Sun {
  // the middle of the month, as days into the year; the sun's declination then
  const day = (month - 0.5) * (365 / 12);
  const dec = TILT * Math.sin((2 * Math.PI * (day - 81)) / 365);
  // the hour angle: 0 at noon, + in the afternoon (the sun to the west)
  const h = ((minutes / 60 - 12) / 24) * 2 * Math.PI;
  const up = Math.sin(LATITUDE) * Math.sin(dec) + Math.cos(LATITUDE) * Math.cos(dec) * Math.cos(h);
  const elevation = Math.asin(Math.max(-1, Math.min(1, up)));
  // east-west, and north-south, parts of the direction (from the hour angle and declination)
  const west = Math.cos(dec) * Math.sin(h);
  const north =
    Math.cos(LATITUDE) * Math.sin(dec) - Math.sin(LATITUDE) * Math.cos(dec) * Math.cos(h);
  return { elevation, toward: [west, up, north] };
}

export type RoomLight = {
  // direct sun through the window: how strong (0..1), and from which side (-1 east, the left ..
  // 1 west, the right)
  readonly sun: number;
  readonly sunX: number;
  // how long the shadows fall (0 short, 1 long: a low sun)
  readonly length: number;
  // the low sun's orange glow (0..1)
  readonly warm: number;
  // how dark the room is (0..1)
  readonly dim: number;
  // the desk lamp (0 off .. 1 on)
  readonly lamp: number;
  readonly sunColour: Rgb;
  // the sky through the window
  readonly sky: Rgb;
  // light from the whole sky (0 night .. 1 a clear midday), and its colour
  readonly ambient: number;
  readonly ambientColour: Rgb;
  // how dark the sun's shadows are (0..1), and how soft their edges (0 sharp .. 1 soft)
  readonly shadow: number;
  readonly softness: number;
  readonly toward: Sun["toward"];
};

const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

const hex = (h: string): Rgb => [
  Number.parseInt(h.slice(1, 3), 16) / 255,
  Number.parseInt(h.slice(3, 5), 16) / 255,
  Number.parseInt(h.slice(5, 7), 16) / 255,
];
const mixRgb = (a: Rgb, b: Rgb, t: number): Rgb => [
  mix(a[0], b[0], t),
  mix(a[1], b[1], t),
  mix(a[2], b[2], t),
];

// colours along the sun's height (radians), mixed evenly between (a steady drift)
type Stops = readonly (readonly [number, Rgb])[];
const along = (stops: Stops, e: number): Rgb => {
  const i = stops.findIndex(([at]) => at > e);
  const hi = stops[i];
  const lo = stops[i - 1];
  if (i === -1) return stops[stops.length - 1]?.[1] ?? [0, 0, 0];
  if (!lo || !hi) return hi?.[1] ?? [0, 0, 0];
  return mixRgb(lo[1], hi[1], (e - lo[0]) / (hi[0] - lo[0]));
};

// night, through violet and pink to orange near the horizon, then the day's blue
const SKY: Stops = [
  [-0.42, hex("#0b1228")],
  [-0.32, hex("#1d2454")],
  [-0.22, hex("#4f4680")],
  [-0.08, hex("#b06a8c")],
  [0.02, hex("#ee8c5e")],
  [0.12, hex("#f2b88e")],
  [0.3, hex("#b8d4ec")],
  [0.5, hex("#9cc9f0")],
];
// the sun low: red-orange; high: nearly white
const SUN: Stops = [
  [-0.1, hex("#ff6a36")],
  [0.08, hex("#ffa05a")],
  [0.3, hex("#ffd8a6")],
  [0.7, hex("#fff2dc")],
];
const AMBIENT: Stops = [
  [-0.3, hex("#3b4a7a")],
  [-0.05, hex("#a88aa8")],
  [0.1, hex("#f0c8a8")],
  [0.45, hex("#dfe8f5")],
];
const OVERCAST: Rgb = hex("#a9b2bc");

// by the weather: how much of the sun gets through, how grey the sky is, how much sky light
const WEATHER: Readonly<
  Record<Weather, { readonly sun: number; readonly grey: number; readonly ambient: number }>
> = {
  clear: { sun: 1, grey: 0, ambient: 1 },
  cloudy: { sun: 0.25, grey: 0.75, ambient: 0.8 },
  rain: { sun: 0.1, grey: 0.85, ambient: 0.7 },
  snow: { sun: 0.15, grey: 0.7, ambient: 0.9 },
};

export function roomLightAt(minutes: number, month: number, weather: Weather): RoomLight {
  const { elevation: e, toward } = sunAt(minutes, month);
  const w = WEATHER[weather];
  // the room lit by the sky: from deep night to full day over a long dawn
  const day = smooth(-0.3, 0.28, e);
  // the sun itself, coming in from a little before it is up
  const direct = smooth(-0.12, 0.45, e);
  // the low sun's glow: strongest about the horizon, gone by mid-morning
  const glow = smooth(-0.45, 0.1, e) * (1 - smooth(0.1, 0.65, e));
  const grey = (c: Rgb): Rgb => {
    const l = 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];
    const g = mixRgb(OVERCAST, [l, l, l], 0.5);
    // at night the clouds are as dark as the sky
    return mixRgb(c, mixRgb([l, l, l], g, day), w.grey);
  };
  return {
    sun: direct * w.sun,
    sunX: toward[0],
    length: 1 - smooth(0.1, 0.9, e),
    warm: glow * mix(1, 0.4, w.grey),
    dim: mix(0.5, 0, day),
    lamp: 1 - smooth(-0.2, 0.36, e),
    sunColour: along(SUN, e),
    sky: grey(along(SKY, e)),
    ambient: mix(0.1, 1, day) * w.ambient,
    ambientColour: grey(along(AMBIENT, e)),
    shadow: mix(0.35, 1, w.sun) * mix(0.6, 1, smooth(0, 0.5, e)),
    softness: Math.max(1 - smooth(0.05, 0.6, e), w.grey),
    toward,
  };
}
