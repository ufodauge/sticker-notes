import * as THREE from "three";
import {
  CELL,
  cellAt,
  cellCentre,
  DESK,
  firstFree,
  fits,
  ROWS,
  type Cell,
  type Footprint,
} from "../layout.ts";
import type { RoomAssets } from "../room-assets.ts";
import { createShelf, makeAlbum, type Shelf } from "../room-albums.ts";
import { makePocket, type Pocket } from "../room-things.ts";
import { STAND_INS } from "../stand-ins.ts";
import type { Contacts } from "./contact.ts";

// The things on the desk's grid, each on its cells and moved about from cell to cell: the book
// stand at the back left (a spine in it for each album), the laptop at the back right (its lid
// opens and shuts), the lamp beside it (its bulb goes where it is put), the clear pocket, and the
// open album at the front near the hand.

type Kind = "album" | "laptop" | "stand" | "lamp" | "pocket";
type Item = {
  readonly id: string;
  readonly object: THREE.Object3D;
  readonly size: Footprint;
  cell: Cell;
  readonly kind: Kind;
};

export type Furniture = {
  // the open album lying on the desk
  readonly book: THREE.Group;
  readonly shelf: Shelf;
  readonly pocket: Pocket;
  // the kind of thing an item's ID is
  readonly kindOf: (id: unknown) => Kind | null;
  // a thing dragged over the desk: to the cell under `at`, if it fits there; true when it moved
  readonly moveTo: (id: string, at: THREE.Vector3) => boolean;
  // the laptop's lid opened or shut
  readonly toggleLid: () => void;
  // the lid easing toward open or shut, the album on its way; true while either moves
  readonly update: (dt: number, now: number) => boolean;
};

const LID_OPEN = -1.85;

export function createFurniture(
  scene: THREE.Scene,
  assets: RoomAssets,
  contacts: Contacts,
  o: {
    // the lamp's bulb, carried by the lamp
    readonly bulb: THREE.Object3D;
    // the open album's pages to be painted
    readonly paint: () => void;
    readonly reduced: () => boolean;
    // something moved (the shadows are drawn again)
    readonly moved: () => void;
  },
): Furniture {
  const items: Item[] = [];
  const others = (except: string | null) => items.filter((it) => it.id !== except);
  const place = (it: Item) => {
    const at = cellCentre(it.cell, it.size);
    it.object.position.set(at.x, DESK.top, at.z);
  };
  const add = (it: Item) => {
    items.push(it);
    it.object.userData = { item: it.id };
    const under = contacts.patch(it.size.cols * CELL * 0.85, it.size.rows * CELL * 0.85, 0.45);
    under.name = "contact";
    it.object.add(under);
    place(it);
    scene.add(it.object);
  };

  const stand = assets.model("book-stand", STAND_INS["book-stand"]()).object;
  add({
    id: "stand",
    object: stand,
    size: { cols: 2, rows: 1 },
    cell: { col: 0, row: 0 },
    kind: "stand",
  });
  const laptop = assets.model("laptop", STAND_INS.laptop());
  add({
    id: "laptop",
    object: laptop.object,
    size: { cols: 3, rows: 2 },
    cell: { col: 8, row: 0 },
    kind: "laptop",
  });
  // the open album, at the front near the hand; the stand holds a spine for each album
  const albumSize: Footprint = { cols: 4, rows: 3 };
  const book = makeAlbum("#34475f");
  const bookItem: Item = {
    id: "album",
    object: book,
    size: albumSize,
    cell: firstFree(albumSize, items) ?? { col: 4, row: ROWS - albumSize.rows },
    kind: "album",
  };
  add(bookItem);
  const shelf = createShelf(stand, book, {
    rest: () => place(bookItem),
    paint: o.paint,
    reduced: o.reduced,
    moved: o.moved,
  });
  add({
    id: "lamp",
    object: assets.model("lamp", STAND_INS.lamp(), { node: "light", object: o.bulb }).object,
    size: { cols: 1, rows: 1 },
    cell: { col: 11, row: 0 },
    kind: "lamp",
  });
  // the clear pocket, beside the album: what was received and not stuck yet
  const pocket = makePocket();
  add({
    id: "pocket",
    object: pocket.group,
    size: { cols: 2, rows: 2 },
    cell: { col: 9, row: 3 },
    kind: "pocket",
  });

  const lid = { open: true, angle: LID_OPEN };
  return {
    book,
    shelf,
    pocket,
    kindOf: (id) => items.find((it) => it.id === id)?.kind ?? null,
    moveTo: (id, at) => {
      const it = items.find((x) => x.id === id);
      if (!it) return false;
      const cell = cellAt(at.x, at.z, it.size);
      if (
        (cell.col === it.cell.col && cell.row === it.cell.row) ||
        !fits(cell, it.size, others(id))
      )
        return false;
      it.cell = cell;
      place(it);
      return true;
    },
    toggleLid: () => {
      lid.open = !lid.open;
    },
    update: (dt, now) => {
      const to = lid.open ? LID_OPEN : 0;
      const moving = Math.abs(to - lid.angle) > 1e-3;
      lid.angle += (to - lid.angle) * Math.min(1, dt * 6);
      const lidNode = laptop.node("lid");
      if (lidNode) lidNode.rotation.x = lid.angle;
      // the screen lights when open
      const screen = laptop.node("screen");
      const screenMat = screen instanceof THREE.Mesh ? screen.material : null;
      if (screenMat instanceof THREE.MeshStandardMaterial)
        screenMat.emissiveIntensity = lid.open ? 0.35 : 0;
      // an album on its way between the stand and the desk
      const shelving = shelf.tick(now);
      return moving || shelving;
    },
  };
}
