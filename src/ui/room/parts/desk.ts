import * as THREE from "three";
import { CELL, COLS, DESK, DESK_RECT, DRAWER_HOLE as hole, ROOM, ROWS } from "../layout.ts";
import type { RoomAssets } from "../room-assets.ts";
import { DRAWER_PULL, makeDrawerBox, type DrawerBox } from "../room-things.ts";
import { STAND_INS } from "../stand-ins.ts";
import type { Contacts } from "./contact.ts";

// The desk: its model (or stand-in), the soft dark patch under it, the drawer in its front (its
// front and knob and the box behind them slide out as one, with the stickers thrown off the album
// lying on its floor), and the grid over its top, shown while things are being moved.

export type Desk = {
  readonly drawer: {
    readonly box: DrawerBox;
    readonly front: THREE.Object3D;
    // pulled out, or on its way out
    readonly open: () => boolean;
    readonly setOpen: (open: boolean) => void;
    // all the way out
    readonly out: () => boolean;
    // where a sticker thrown away goes: down into the drawer when it is open, else to its front
    readonly into: () => THREE.Vector3;
  };
  readonly setGrid: (shown: boolean) => void;
  // the drawer slides toward out or in; true while it moves
  readonly update: (dt: number) => boolean;
};

export function createDesk(scene: THREE.Scene, assets: RoomAssets, contacts: Contacts): Desk {
  const { deskCentreZ, deskFrontZ } = ROOM;
  // the desk's origin is the middle of its top; its wood is laid on the stand-in's top
  const drawn = STAND_INS.desk();
  const top = drawn.getObjectByName("top");
  if (top instanceof THREE.Mesh && top.material instanceof THREE.MeshStandardMaterial)
    assets.texture("desk-wood", top.material);
  const model = assets.model("desk", drawn).object;
  model.position.set(0, DESK.top, deskCentreZ);
  scene.add(model);
  const under = contacts.patch(DESK.w + 0.1, DESK.d + 0.1, 0.55);
  under.position.set(0, 0.002, deskCentreZ);
  scene.add(under);

  // the drawer: its front, its knob and the box behind them
  const front = new THREE.Mesh(
    new THREE.BoxGeometry(1.1, 0.13, 0.02),
    new THREE.MeshStandardMaterial({ color: "#9a6a42", roughness: 0.7 }),
  );
  front.position.set(hole.x, DESK.top - 0.15, deskFrontZ + 0.025);
  const knob = new THREE.Mesh(
    new THREE.CylinderGeometry(0.025, 0.025, 0.03, 16),
    new THREE.MeshStandardMaterial({ color: "#d9b46a", metalness: 0.7, roughness: 0.3 }),
  );
  knob.rotation.x = Math.PI / 2;
  knob.position.set(hole.x, DESK.top - 0.15, deskFrontZ + 0.05);
  const box = makeDrawerBox();
  box.group.position.set(hole.x, hole.y0 + 0.005, deskFrontZ);
  const drawer = new THREE.Group();
  drawer.add(front, knob, box.group);
  scene.add(drawer);
  front.userData = { thing: "drawer-front" };
  knob.userData = { thing: "drawer-front" };
  box.group.userData = { thing: "drawer-inside" };
  const state = { open: false, out: 0 };

  // the grid, shown while things are being moved
  const y = DESK.top + 0.002;
  const { left, back } = DESK_RECT;
  const points = [
    ...Array.from({ length: COLS + 1 }, (_, c) => [
      new THREE.Vector3(left + c * CELL, y, back),
      new THREE.Vector3(left + c * CELL, y, back + DESK.d),
    ]),
    ...Array.from({ length: ROWS + 1 }, (_, r) => [
      new THREE.Vector3(left, y, back + r * CELL),
      new THREE.Vector3(left + DESK.w, y, back + r * CELL),
    ]),
  ].flat();
  const grid = new THREE.LineSegments(
    new THREE.BufferGeometry().setFromPoints(points),
    new THREE.LineBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.35 }),
  );
  grid.visible = false;
  scene.add(grid);

  return {
    drawer: {
      box,
      front,
      open: () => state.open,
      setOpen: (open) => {
        state.open = open;
      },
      out: () => state.out > DRAWER_PULL * 0.9,
      into: () =>
        state.open
          ? new THREE.Vector3(hole.x, hole.y0 + 0.06, deskFrontZ + DRAWER_PULL - 0.3)
          : new THREE.Vector3(hole.x, DESK.top - 0.12, deskFrontZ + 0.06),
    },
    setGrid: (shown) => {
      grid.visible = shown;
    },
    update: (dt) => {
      const to = state.open ? DRAWER_PULL : 0;
      const moving = Math.abs(to - state.out) > 1e-4;
      state.out += (to - state.out) * Math.min(1, dt * 7);
      drawer.position.z = state.out;
      return moving;
    },
  };
}
