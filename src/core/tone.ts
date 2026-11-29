import { oklabToRgb, rgbToOklab } from "./palette.ts";
import { ALPHA_THRESHOLD, type Rgba } from "./quantize.ts";

// A photo shrunk to 32×32 reads paler than it looked: the averaging and the palettes' few colours
// both pull it toward grey. Its colours are made a little stronger first (OKLab chroma ×1.3) and
// its light and dark a little further apart (around its mean lightness, ×1.1), so the sticker reads
// as the photo. Pixel art and the few-colour pictures are not touched (they are taken as drawn).
const CHROMA_GAIN = 1.3;
const CONTRAST_GAIN = 1.1;

export function liven(img: Rgba): Rgba {
  const n = img.width * img.height;
  const lab = Array.from({ length: n }, (_, p) =>
    rgbToOklab([img.data[p * 4] ?? 0, img.data[p * 4 + 1] ?? 0, img.data[p * 4 + 2] ?? 0]),
  );
  const opaque = lab.filter((_, p) => (img.data[p * 4 + 3] ?? 255) >= ALPHA_THRESHOLD);
  const mean = opaque.reduce((sum, c) => sum + c[0], 0) / Math.max(1, opaque.length);
  const data = new Uint8ClampedArray(img.data);
  lab.forEach(([L, a, b], p) => {
    const lit = Math.min(1, Math.max(0, mean + (L - mean) * CONTRAST_GAIN));
    data.set(oklabToRgb([lit, a * CHROMA_GAIN, b * CHROMA_GAIN]), p * 4);
  });
  return { width: img.width, height: img.height, data };
}
