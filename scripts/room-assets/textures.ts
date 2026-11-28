import sharp from "sharp";

// The 3D desk's pictures, drawn pixel by pixel from code: soft, calm and seamless (every pattern
// repeats a whole number of times across the picture, so it tiles without a join).

const SIZE = 512;

// a small seeded random (the same pictures every run)
function random(seed: number): () => number {
  const s = { v: seed >>> 0 };
  return () => {
    s.v = (s.v + 0x6d2b79f5) >>> 0;
    const t0 = Math.imul(s.v ^ (s.v >>> 15), 1 | s.v);
    const t = (t0 + Math.imul(t0 ^ (t0 >>> 7), 61 | t0)) ^ t0;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// smooth noise in 0..1 over the picture (u, v in 0..1), repeating: `pu` × `pv` cells
function noise(pu: number, pv: number, seed: number): (u: number, v: number) => number {
  const r = random(seed);
  const grid = Float32Array.from({ length: pu * pv }, () => r());
  const at = (i: number, j: number) =>
    grid[(((j % pv) + pv) % pv) * pu + (((i % pu) + pu) % pu)] ?? 0;
  const ease = (t: number) => t * t * (3 - 2 * t);
  return (u, v) => {
    const x = u * pu;
    const y = v * pv;
    const i = Math.floor(x);
    const j = Math.floor(y);
    const fx = ease(x - i);
    const fy = ease(y - j);
    const top = at(i, j) + (at(i + 1, j) - at(i, j)) * fx;
    const bottom = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * fx;
    return top + (bottom - top) * fy;
  };
}

type RGB = readonly [number, number, number];
const hex = (h: string): RGB => [
  Number.parseInt(h.slice(1, 3), 16),
  Number.parseInt(h.slice(3, 5), 16),
  Number.parseInt(h.slice(5, 7), 16),
];
const mix = (a: RGB, b: RGB, t: number): RGB => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
const clamp = (x: number) => Math.min(1, Math.max(0, x));

async function picture(colour: (u: number, v: number) => RGB): Promise<Uint8Array> {
  const px = new Uint8Array(SIZE * SIZE * 3);
  Array.from({ length: SIZE }, (_, y) => y).forEach((y) =>
    Array.from({ length: SIZE }, (_, x) => x).forEach((x) => {
      const c = colour((x + 0.5) / SIZE, (y + 0.5) / SIZE);
      px.set(
        c.map((k) => Math.round(Math.min(255, Math.max(0, k)))),
        (y * SIZE + x) * 3,
      );
    }),
  );
  const png = await sharp(px, { raw: { width: SIZE, height: SIZE, channels: 3 } })
    .png({ compressionLevel: 9, adaptiveFiltering: true, palette: true, colours: 96, dither: 0.6 })
    .toBuffer();
  return new Uint8Array(png);
}

// Wood with its grain along the picture's x: soft growth lines, gently wavering, and fine fibres.
// `lines`: growth lines across the picture.
function grain(
  u: number,
  v: number,
  lines: number,
  seed: number,
): { readonly line: number; readonly fibre: number; readonly patch: number } {
  const warp = noise(2, 3, seed);
  const warp2 = noise(4, 6, seed + 1);
  const fibres = noise(3, 160, seed + 2);
  const patches = noise(3, 3, seed + 3);
  const r = v * lines + (warp(u, v) - 0.5) * 1.3 + (warp2(u, v) - 0.5) * 0.35;
  const wave = 0.5 + 0.5 * Math.sin(r * Math.PI * 2);
  return { line: wave ** 4, fibre: fibres(u, v), patch: patches(u, v) };
}

// the desk's top: warm honey-coloured wood (the drawer front, drawn in code, is #9a6a42)
export const deskWood = () => {
  const light = hex("#cf9a66");
  const dark = hex("#a26b40");
  return picture((u, v) => {
    const g = grain(u, v, 13, 11);
    const t = clamp(0.25 + g.line * 0.28 + (g.fibre - 0.5) * 0.3 + (g.patch - 0.5) * 0.3);
    return mix(light, dark, t);
  });
};

// the floor: boards along the picture's y (toward the window), 8 across the picture (2 m), each
// cut once or twice along its length, each a little lighter or darker
export const floorWood = () => {
  const boards = 8;
  const r = random(21);
  const cuts = Array.from({ length: boards }, () => {
    const a = r();
    return r() < 0.5 ? [a] : [a, (a + 0.4 + r() * 0.2) % 1];
  });
  const tones = Array.from({ length: boards * 3 }, () => r() - 0.5);
  const light = hex("#9a6c45");
  const dark = hex("#6e4a2e");
  const gap = hex("#3e2a1c");
  return picture((u, v) => {
    const b = Math.min(boards - 1, Math.floor(u * boards));
    const across = u * boards - b;
    const cut = cuts[b] ?? [];
    // which piece of the board, and how near a cut
    const piece = cut.filter((c) => v > c).length % Math.max(1, cut.length);
    const nearCut = Math.min(...cut.map((c) => Math.min(Math.abs(v - c), 1 - Math.abs(v - c))));
    const g = grain(v, u * boards + b * 0.37, 1.5, 31 + b);
    const tone = tones[b * 3 + piece] ?? 0;
    const t = clamp(0.4 + tone * 0.5 + g.line * 0.35 + (g.fibre - 0.5) * 0.3);
    const wood = mix(light, dark, t);
    const edge = Math.min(across, 1 - across) * (SIZE / boards);
    const seam = edge < 1.2 || nearCut * SIZE < 1 ? 0.75 : edge < 2.5 ? 0.25 : 0;
    return mix(wood, gap, seam);
  });
};

// the walls: warm plaster, barely mottled
export const wall = () => {
  const base = hex("#ebe3d6");
  const shade = hex("#d9cfbf");
  const low = noise(4, 4, 41);
  const mid = noise(16, 16, 42);
  const fine = noise(64, 64, 43);
  return picture((u, v) => {
    const t = clamp(
      0.3 + (low(u, v) - 0.5) * 0.5 + (mid(u, v) - 0.5) * 0.3 + (fine(u, v) - 0.5) * 0.25,
    );
    return mix(base, shade, t * 0.6);
  });
};
