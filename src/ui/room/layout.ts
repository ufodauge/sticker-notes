import type { DeskRect } from "./room-stickers.ts";

// Where things are in the 3D desk's room, and the desk's grid (pure numbers: no three.js, no DOM).
// The desk is pushed against the room's wall; in the wall, a window seat: a recess whose side
// walls narrow toward the back, with a seat at about the desk's height and the window at its
// back. Axes: y up, +z toward the one looking, the window at -z.

// the desk's grid: cells of 0.25 (a quarter of the desk's depth unit)
export const CELL = 0.25;
export const COLS = 12;
export const ROWS = 6;
export const DESK = { w: COLS * CELL, d: ROWS * CELL, top: 0.75 } as const;

const deskBackZ = -1.0;
const roomWallZ = deskBackZ - 0.02;
const seatDepth = 0.9;
const seatFront = DESK.w + 0.1;
const seatTop = DESK.top - 0.05;

export const ROOM = {
  deskBackZ,
  // the room's wall runs just behind the desk
  roomWallZ,
  seatDepth,
  // the window's wall, at the recess's back
  wallZ: roomWallZ - seatDepth,
  // the seat's width at the room's wall and at the window
  seatFront,
  seatBack: seatFront * 0.68,
  seatTop,
  wallH: 6,
  deskCentreZ: deskBackZ + 0.05 + DESK.d / 2,
  deskFrontZ: deskBackZ + 0.1 + DESK.d,
} as const;

// the window at the recess's back: from just above the seat up
export const WINDOW = { x: 0, y: seatTop + 1.0, w: ROOM.seatBack - 0.04, h: 1.8 } as const;

// the opening in the desk's front the drawer slides out of
export const DRAWER_HOLE = {
  x: -DESK.w / 2 + 0.7,
  w: 1.02,
  y0: DESK.top - 0.215,
  y1: DESK.top - 0.09,
} as const;

// the desk's top, where the grid and the stickers stuck on it lie
export const DESK_RECT: DeskRect = {
  left: -DESK.w / 2,
  back: deskBackZ + 0.05,
  w: DESK.w,
  d: DESK.d,
  top: DESK.top,
};

export type Footprint = { readonly cols: number; readonly rows: number };
export type Cell = { readonly col: number; readonly row: number };
// a thing on the grid
export type Placed = { readonly id: string; readonly cell: Cell; readonly size: Footprint };

// a thing of this size can lie at this cell: on the desk, over none of the others
export const fits = (cell: Cell, size: Footprint, others: readonly Placed[]): boolean =>
  cell.col >= 0 &&
  cell.row >= 0 &&
  cell.col + size.cols <= COLS &&
  cell.row + size.rows <= ROWS &&
  others.every(
    (o) =>
      cell.col + size.cols <= o.cell.col ||
      o.cell.col + o.size.cols <= cell.col ||
      cell.row + size.rows <= o.cell.row ||
      o.cell.row + o.size.rows <= cell.row,
  );

// the columns tried first: the middle, then out to the sides
const FRONT_ORDER = [4, 5, 3, 6, 2, 7, 1, 8, 0];

// where a thing put down lies first: at the front near the hand, toward the middle
export const firstFree = (size: Footprint, others: readonly Placed[]): Cell | undefined =>
  Array.from({ length: ROWS * COLS }, (_, i) => ({
    col: FRONT_ORDER[i % COLS] ?? i % COLS,
    row: ROWS - size.rows - Math.floor(i / COLS),
  })).find((c) => c.row >= 0 && fits(c, size, others));

// the middle of a thing lying at a cell, on the desk's top
export const cellCentre = (cell: Cell, size: Footprint): { x: number; z: number } => ({
  x: DESK_RECT.left + (cell.col + size.cols / 2) * CELL,
  z: DESK_RECT.back + (cell.row + size.rows / 2) * CELL,
});

// the cell a thing of this size lies at when its middle is nearest to x, z
export const cellAt = (x: number, z: number, size: Footprint): Cell => ({
  col: Math.round((x - DESK_RECT.left) / CELL - size.cols / 2),
  row: Math.round((z - DESK_RECT.back) / CELL - size.rows / 2),
});

// a point of the desk's top as a point of the flat desk (0..1 each way), or null off the top
export const deskUV = (x: number, z: number): { u: number; v: number } | null => {
  const u = (x - DESK_RECT.left) / DESK_RECT.w;
  const v = (z - DESK_RECT.back) / DESK_RECT.d;
  return u >= 0 && u <= 1 && v >= 0 && v <= 1 ? { u, v } : null;
};
