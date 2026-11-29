import { expect, test } from "vite-plus/test";
import {
  CELL,
  COLS,
  DESK,
  DESK_RECT,
  ROWS,
  cellAt,
  cellCentre,
  deskUV,
  firstFree,
  fits,
  type Placed,
} from "./layout.ts";

const laptop: Placed = { id: "laptop", cell: { col: 8, row: 0 }, size: { cols: 3, rows: 2 } };
const stand: Placed = { id: "stand", cell: { col: 0, row: 0 }, size: { cols: 2, rows: 1 } };

test("the grid covers the desk's top", () => {
  expect(COLS * CELL).toBe(DESK.w);
  expect(ROWS * CELL).toBe(DESK.d);
});

test("a thing fits on the desk where nothing else lies", () => {
  const size = { cols: 2, rows: 2 };
  expect(fits({ col: 0, row: 1 }, size, [stand, laptop])).toBe(true);
  // over the laptop, by one cell
  expect(fits({ col: 7, row: 1 }, size, [stand, laptop])).toBe(false);
  // right beside it (edges touching)
  expect(fits({ col: 6, row: 0 }, size, [stand, laptop])).toBe(true);
});

test("a thing never hangs over the desk's edges", () => {
  const size = { cols: 4, rows: 3 };
  expect(fits({ col: -1, row: 0 }, size, [])).toBe(false);
  expect(fits({ col: 0, row: -1 }, size, [])).toBe(false);
  expect(fits({ col: COLS - 3, row: 0 }, size, [])).toBe(false);
  expect(fits({ col: COLS - 4, row: ROWS - 3 }, size, [])).toBe(true);
  expect(fits({ col: 0, row: ROWS - 2 }, size, [])).toBe(false);
});

test("a thing put down lies at the front, toward the middle, where it fits", () => {
  const album = { cols: 4, rows: 3 };
  expect(firstFree(album, [stand, laptop])).toEqual({ col: 4, row: ROWS - 3 });
  // the middle taken: the next column out
  const middle: Placed = { id: "m", cell: { col: 4, row: 5 }, size: { cols: 1, rows: 1 } };
  expect(firstFree(album, [middle])).toEqual({ col: 5, row: ROWS - 3 });
  // nowhere at all
  const all: Placed = { id: "all", cell: { col: 0, row: 0 }, size: { cols: COLS, rows: ROWS } };
  expect(firstFree(album, [all])).toBeUndefined();
});

test("a cell's middle maps back to the cell", () => {
  const size = { cols: 3, rows: 2 };
  const at = cellCentre({ col: 8, row: 0 }, size);
  expect(at.x).toBeCloseTo(DESK_RECT.left + 9.5 * CELL, 9);
  expect(at.z).toBeCloseTo(DESK_RECT.back + CELL, 9);
  expect(cellAt(at.x, at.z, size)).toEqual({ col: 8, row: 0 });
  // dragged a little off the middle: still the same cell; half a cell over: the next
  expect(cellAt(at.x + CELL * 0.4, at.z + CELL * 0.4, size)).toEqual({ col: 8, row: 0 });
  expect(cellAt(at.x + CELL * 0.6, at.z, size)).toEqual({ col: 9, row: 0 });
});

test("a point of the desk's top is a point of the flat desk; off the top it is none", () => {
  expect(deskUV(DESK_RECT.left, DESK_RECT.back)).toEqual({ u: 0, v: 0 });
  const mid = deskUV(0, DESK_RECT.back + DESK.d / 2);
  expect(mid?.u).toBeCloseTo(0.5, 9);
  expect(mid?.v).toBeCloseTo(0.5, 9);
  expect(deskUV(DESK_RECT.left - 0.01, DESK_RECT.back)).toBeNull();
  expect(deskUV(0, DESK_RECT.back + DESK.d + 0.01)).toBeNull();
});
