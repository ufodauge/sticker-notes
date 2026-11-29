import { oklabToRgb, rgbToOklab } from "./palette.ts";
import type { Rgba } from "./quantize.ts";

// A photo shrunk to 32×32 reads paler than it looked: the averaging and the palettes' few colours
// both pull it toward grey. Its colours are made a little stronger first (OKLab chroma ×1.3), so
// the palettes that keep its hues win and the sticker reads as the photo. Lightness is left as it
// is (a contrast gain too turned a flat navy logo into CGA's harsh blue). Pixel art and 32×32
// pictures are not touched (they are taken as drawn).
const CHROMA_GAIN = 1.3;

export function liven(img: Rgba): Rgba {
  const data = new Uint8ClampedArray(img.data);
  for (let p = 0; p < img.width * img.height; p++) {
    const [L, a, b] = rgbToOklab([
      img.data[p * 4] ?? 0,
      img.data[p * 4 + 1] ?? 0,
      img.data[p * 4 + 2] ?? 0,
    ]);
    data.set(oklabToRgb([L, a * CHROMA_GAIN, b * CHROMA_GAIN]), p * 4);
  }
  return { width: img.width, height: img.height, data };
}
