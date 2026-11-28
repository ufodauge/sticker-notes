import { expect, test } from "vite-plus/test";
import { deskSize, fromDesk, toDesk, type DeskRect } from "./room-stickers.ts";

// the 3D desk's top: 3 wide, 1.5 deep, as in room-scene.ts
const RECT: DeskRect = { left: -1.5, back: -0.95, w: 3, d: 1.5, top: 0.75 };

test("the middle of the flat desk is the middle of the 3D desk's top", () => {
  const at = toDesk(RECT, 0.5, 0.5);
  expect(at.x).toBeCloseTo(0, 9);
  expect(at.z).toBeCloseTo(-0.2, 9);
});

test("the corners of the flat desk are the corners of the top", () => {
  expect(toDesk(RECT, 0, 0)).toEqual({ x: -1.5, z: -0.95 });
  expect(toDesk(RECT, 1, 1)).toEqual({ x: 1.5, z: 0.55 });
});

test("a place on the top maps back to where it came from; past the edge it stops at the edge", () => {
  const at = toDesk(RECT, 0.3, 0.8);
  const back = fromDesk(RECT, at.x, at.z);
  expect(back.u).toBeCloseTo(0.3, 9);
  expect(back.v).toBeCloseTo(0.8, 9);
  expect(fromDesk(RECT, -9, 9)).toEqual({ u: 0, v: 1 });
});

test("a sticker grows with its scale, and stays a fraction of the desk", () => {
  expect(deskSize(2)).toBeCloseTo(deskSize(1) * 2, 9);
  expect(deskSize(4)).toBeLessThan(RECT.d / 2);
});
