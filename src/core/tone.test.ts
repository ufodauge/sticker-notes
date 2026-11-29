import { describe, expect, test } from "vite-plus/test";
import { oklabToRgb, rgbToOklab } from "./palette.ts";
import type { Rgba } from "./quantize.ts";
import { liven } from "./tone.ts";

const image = (pixels: readonly (readonly number[])[]): Rgba => {
  const data = new Uint8ClampedArray(pixels.length * 4);
  pixels.forEach((p, i) => data.set(p, i * 4));
  return { width: pixels.length, height: 1, data };
};

const chroma = (rgb: readonly number[]) => {
  const [, a, b] = rgbToOklab([rgb[0] ?? 0, rgb[1] ?? 0, rgb[2] ?? 0]);
  return Math.hypot(a, b);
};

describe("oklabToRgb", () => {
  test("is the inverse of rgbToOklab", () => {
    for (const rgb of [
      [0, 0, 0],
      [255, 255, 255],
      [200, 30, 90],
      [12, 140, 220],
    ] as const)
      expect(oklabToRgb(rgbToOklab(rgb))).toEqual(rgb);
  });
});

describe("liven", () => {
  test("a muted colour comes out stronger, a grey stays grey", () => {
    const out = liven(
      image([
        [110, 125, 105, 255],
        [128, 128, 128, 255],
      ]),
    );
    const muted = Array.from(out.data.subarray(0, 3));
    const grey = Array.from(out.data.subarray(4, 7));
    expect(chroma(muted)).toBeGreaterThan(chroma([110, 125, 105]) * 1.2);
    expect(grey[0]).toBe(grey[1]);
    expect(grey[1]).toBe(grey[2]);
  });

  test("light and dark move apart around the picture's mean", () => {
    const out = liven(
      image([
        [60, 60, 60, 255],
        [180, 180, 180, 255],
      ]),
    );
    expect(out.data[0]).toBeLessThan(60);
    expect(out.data[4]).toBeGreaterThan(180);
  });

  test("alpha is kept, and transparent pixels do not move the mean", () => {
    const out = liven(
      image([
        [200, 40, 40, 255],
        [0, 0, 0, 0],
      ]),
    );
    expect(out.data[3]).toBe(255);
    expect(out.data[7]).toBe(0);
    // a single opaque pixel is its own mean: its lightness stays
    const before = rgbToOklab([200, 40, 40])[0];
    const after = rgbToOklab([out.data[0] ?? 0, out.data[1] ?? 0, out.data[2] ?? 0])[0];
    expect(after).toBeCloseTo(before, 1);
  });
});
