import * as THREE from "three";
import { ROOM, WINDOW } from "../layout.ts";
import type { RoomAssets } from "../room-assets.ts";
import { STAND_INS } from "../stand-ins.ts";
import type { Contacts } from "./contact.ts";

// The room round the desk: the floor, the wall behind the desk with the window seat cut into it
// (side walls closing in toward the window, a seat at about the desk's height), the window's frame
// and the sky outside it, and the plant on the seat. Through the window there is only the sky.

export type Shell = {
  // the sky's colour (the light sets it by the hour)
  readonly sky: THREE.MeshBasicMaterial;
};

export function createShell(scene: THREE.Scene, assets: RoomAssets, contacts: Contacts): Shell {
  const { roomWallZ, seatDepth, wallZ, seatFront, seatBack, seatTop, wallH } = ROOM;
  const floorMat = new THREE.MeshStandardMaterial({ color: "#6b4a33", roughness: 0.85 });
  assets.texture("floor-wood", floorMat);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(12, 6), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.z = roomWallZ + 3;
  floor.receiveShadow = true;
  scene.add(floor);
  const wallMat = new THREE.MeshStandardMaterial({ color: "#e9e2d6", roughness: 0.95 });
  assets.texture("wall", wallMat);
  const solid = (m: THREE.Mesh) => {
    // the sun comes in through the window only
    m.receiveShadow = true;
    m.castShadow = true;
    scene.add(m);
  };
  // the room's wall, on both sides of the recess: solid back to the window's line (the recess is
  // cut into it), and taller than where one looks from, so nothing is seen over it
  [
    [-5, -seatFront / 2],
    [seatFront / 2, 5],
  ].forEach(([x0 = 0, x1 = 0]) => {
    const m = new THREE.Mesh(
      new THREE.BoxGeometry(x1 - x0, wallH, roomWallZ - wallZ + 0.1),
      wallMat,
    );
    m.position.set((x0 + x1) / 2, wallH / 2, (roomWallZ + wallZ) / 2);
    solid(m);
  });
  // the recess's side walls, closing in toward the window
  const slant = (seatFront - seatBack) / 2;
  const sideLength = Math.hypot(slant, seatDepth);
  [-1, 1].forEach((side) => {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(0.08, wallH, sideLength), wallMat);
    wall.position.set(
      (side * (seatFront / 2 + seatBack / 2)) / 2,
      wallH / 2,
      (roomWallZ + wallZ) / 2,
    );
    wall.rotation.y = Math.atan2(side * slant, seatDepth);
    solid(wall);
  });
  // the seat: a board over the recess's floor, cut to its shape
  const seatShape = new THREE.Shape();
  seatShape.moveTo(-seatFront / 2, -roomWallZ);
  seatShape.lineTo(seatFront / 2, -roomWallZ);
  seatShape.lineTo(seatBack / 2, -wallZ);
  seatShape.lineTo(-seatBack / 2, -wallZ);
  seatShape.closePath();
  const seat = new THREE.Mesh(
    new THREE.ExtrudeGeometry(seatShape, { depth: seatTop, bevelEnabled: false }),
    new THREE.MeshStandardMaterial({ color: "#efe9df", roughness: 0.8 }),
  );
  seat.rotation.x = -Math.PI / 2;
  solid(seat);
  // the wall over the window
  const above = new THREE.Mesh(
    new THREE.BoxGeometry(seatFront, wallH - (WINDOW.y + WINDOW.h / 2), 0.1),
    wallMat,
  );
  above.position.set(0, (wallH + WINDOW.y + WINDOW.h / 2) / 2, wallZ);
  solid(above);
  // the window's frame throws a cross over the seat and the desk
  const frame = assets.model("window-frame", STAND_INS["window-frame"]()).object;
  frame.position.set(WINDOW.x, WINDOW.y, wallZ);
  scene.add(frame);
  const sky = new THREE.MeshBasicMaterial({ color: "#9cc9f0" });
  const skyPlane = new THREE.Mesh(new THREE.PlaneGeometry(12, 7), sky);
  skyPlane.position.set(WINDOW.x, WINDOW.y, wallZ - 3);
  scene.add(skyPlane);
  // the plant on the seat
  const plant = assets.model("plant", STAND_INS.plant()).object;
  plant.position.set(-seatBack / 2 + 0.3, seatTop, wallZ + 0.3);
  plant.add(contacts.patch(0.4, 0.4, 0.5));
  scene.add(plant);
  return { sky };
}
