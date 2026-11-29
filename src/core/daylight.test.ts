import { describe, expect, test } from "vite-plus/test";
import {
  lightAt,
  phaseOf,
  roomLightAt,
  sunAt,
  type Light,
  type RoomLight,
  type Weather,
} from "./daylight.ts";

const at = (h: number, m = 0) => h * 60 + m;
const phase = (minutes: number) => phaseOf(lightAt(minutes), minutes);

describe("lightAt", () => {
  test("night: the lamp on, the room dim, no sun", () => {
    const l = lightAt(at(23));
    expect(l.lamp).toBe(1);
    expect(l.sun).toBe(0);
    expect(l.dim).toBeGreaterThan(0.4);
    expect(lightAt(at(3))).toEqual(l);
  });

  test("morning sun comes low from the left; evening sun low from the right, warm", () => {
    const morning = lightAt(at(6, 30));
    expect(morning).toMatchObject({ sun: 1, sunX: -1, lamp: 0 });
    expect(morning.length).toBeGreaterThan(0.8);
    const evening = lightAt(at(17, 30));
    expect(evening).toMatchObject({ sun: 1, sunX: 1, warm: 1, length: 1 });
  });

  test("midday is plain daylight: nothing at all", () => {
    expect(lightAt(at(12))).toEqual({
      sun: 0,
      sunX: 0,
      length: 0,
      warm: 0,
      dim: 0,
      lamp: 0,
    });
  });

  test("the light drifts minute by minute, never jumping, and wraps round midnight", () => {
    const keys: (keyof Light)[] = ["sun", "sunX", "length", "warm", "dim", "lamp"];
    const worst = Array.from({ length: 24 * 60 }, (_, m) => {
      const a = lightAt(m);
      const b = lightAt(m + 1);
      return Math.max(...keys.map((k) => Math.abs(a[k] - b[k])));
    }).reduce((x, y) => Math.max(x, y));
    expect(worst).toBeLessThan(0.025);
    expect(lightAt(-60)).toEqual(lightAt(at(23)));
    expect(lightAt(at(24) + 30)).toEqual(lightAt(30));
  });

  test("every value stays within its range", () => {
    for (let m = 0; m < 24 * 60; m += 7) {
      const l = lightAt(m);
      for (const v of [l.sun, l.length, l.warm, l.dim, l.lamp]) {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
      }
      expect(Math.abs(l.sunX)).toBeLessThanOrEqual(1);
    }
  });
});

describe("phaseOf", () => {
  test("names the part of the day", () => {
    expect(phase(at(7))).toBe("morning");
    expect(phase(at(12))).toBe("day");
    expect(phase(at(17, 30))).toBe("evening");
    expect(phase(at(21))).toBe("night");
    expect(phase(at(2))).toBe("night");
  });

  test("the device's clock alone decides it, at any minute of those parts", () => {
    expect(phase(at(7))).toBe("morning");
    expect(phase(at(12, 30))).toBe("day");
    expect(phase(at(17, 40))).toBe("evening");
    expect(phase(at(22))).toBe("night");
  });

  test("it moves on with the clock: evening at 18:00, night an hour later", () => {
    expect(phase(at(18))).toBe("evening");
    expect(phase(at(19))).toBe("night");
  });

  test("midday's day light lays nothing over the desk; the evening's does", () => {
    const midday = lightAt(at(12, 30));
    expect(phaseOf(midday, at(12, 30))).toBe("day");
    expect(Math.max(midday.sun, midday.dim, midday.warm, midday.lamp)).toBe(0);
    const evening = lightAt(at(17, 30));
    expect(evening.sun).toBeGreaterThan(0.5);
  });
});

const WEATHERS: readonly Weather[] = ["clear", "cloudy", "rain", "snow"];
const MONTHS = Array.from({ length: 12 }, (_, i) => i + 1);
const QUARTERS = Array.from({ length: 24 * 4 + 1 }, (_, i) => i * 15);

// every number the 3D desk lights itself with, colours as their channels
const numbers = (l: RoomLight): Readonly<Record<string, number>> =>
  Object.fromEntries(
    Object.entries(l).flatMap(([k, v]: [string, number | readonly number[]]) =>
      typeof v === "number" ? [[k, v]] : v.map((x, i) => [`${k}.${i}`, x]),
    ),
  );

describe("sunAt", () => {
  test("rises earlier and stands higher in summer", () => {
    const riseOf = (month: number) =>
      Array.from({ length: 24 * 60 }, (_, m) => m).find((m) => sunAt(m, month).elevation >= 0);
    expect(riseOf(6)).toBeLessThan(at(5, 15));
    expect(riseOf(12)).toBeGreaterThan(at(6, 45));
    expect(sunAt(at(12), 6).elevation).toBeGreaterThan(sunAt(at(12), 12).elevation);
    expect(sunAt(at(0), 6).elevation).toBeLessThan(0);
  });

  test("comes from the east in the morning, the south at noon, the west in the evening", () => {
    expect(sunAt(at(8), 3).toward[0]).toBeLessThan(-0.5);
    expect(Math.abs(sunAt(at(12), 3).toward[0])).toBeLessThan(1e-9);
    expect(sunAt(at(12), 3).toward[2]).toBeLessThan(0);
    expect(sunAt(at(16), 3).toward[0]).toBeGreaterThan(0.5);
    const [x, y, z] = sunAt(at(9, 20), 7).toward;
    expect(Math.hypot(x, y, z)).toBeCloseTo(1, 9);
  });
});

describe("roomLightAt", () => {
  test.each(WEATHERS)("in %s weather, no quantity jumps between quarter hours", (weather) => {
    const worst = MONTHS.flatMap((month) =>
      QUARTERS.slice(1).map((m) => {
        const a = numbers(roomLightAt(m - 15, month, weather));
        const b = numbers(roomLightAt(m, month, weather));
        return Math.max(...Object.keys(a).map((k) => Math.abs((a[k] ?? 0) - (b[k] ?? 0))));
      }),
    ).reduce((x, y) => Math.max(x, y));
    expect(worst).toBeLessThan(0.15);
  });

  test("midnight joins the next day", () => {
    const a = numbers(roomLightAt(24 * 60, 4, "clear"));
    const b = numbers(roomLightAt(0, 4, "clear"));
    Object.keys(a).forEach((k) => expect(a[k], k).toBeCloseTo(b[k] ?? NaN, 9));
  });

  test("every value stays within its range", () => {
    MONTHS.forEach((month) =>
      WEATHERS.forEach((weather) =>
        QUARTERS.forEach((m) => {
          const l = numbers(roomLightAt(m, month, weather));
          Object.entries(l).forEach(([k, v]) => {
            expect(v, k).toBeGreaterThanOrEqual(k === "sunX" || k.startsWith("toward") ? -1 : 0);
            expect(v, k).toBeLessThanOrEqual(1);
          });
        }),
      ),
    );
  });

  test("night is dark with the lamp on; midday is bright with it off; dawn is in between", () => {
    const night = roomLightAt(at(1), 6, "clear");
    const noon = roomLightAt(at(12), 6, "clear");
    const dawn = roomLightAt(at(4, 45), 6, "clear");
    expect(night.sun).toBe(0);
    expect(night.lamp).toBe(1);
    expect(noon.lamp).toBe(0);
    expect(noon.sun).toBe(1);
    expect(dawn.ambient).toBeGreaterThan(night.ambient);
    expect(dawn.ambient).toBeLessThan(noon.ambient);
    expect(dawn.lamp).toBeGreaterThan(0);
    expect(dawn.lamp).toBeLessThan(1);
    // the dawn sky is warm (more red than blue), the day's is blue
    expect(dawn.sky[0]).toBeGreaterThan(dawn.sky[2]);
    expect(noon.sky[2]).toBeGreaterThan(noon.sky[0]);
    expect(dawn.warm).toBeGreaterThan(noon.warm);
  });

  test("cloud dims the sun and greys the sky, and softens the shadows", () => {
    const clear = roomLightAt(at(11), 5, "clear");
    const cloudy = roomLightAt(at(11), 5, "cloudy");
    expect(cloudy.sun).toBeLessThan(clear.sun * 0.5);
    expect(cloudy.ambient).toBeLessThan(clear.ambient);
    expect(cloudy.softness).toBeGreaterThan(clear.softness);
    const spread = (c: readonly number[]) => Math.max(...c) - Math.min(...c);
    expect(spread(cloudy.sky)).toBeLessThan(spread(clear.sky));
  });
});
