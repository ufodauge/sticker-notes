import * as THREE from "three";
import { expect, test } from "vite-plus/test";
import { HOME, LOOK, MIN_HEIGHT, farthest, keepOnDesk, overAlbum } from "./camera-rig.ts";
import { DESK, ROOM } from "./layout.ts";

test("the point looked at is kept on the desk's top, the camera moving with it", () => {
  const position = HOME.clone().add(new THREE.Vector3(5, 0, -9));
  const target = LOOK.clone().add(new THREE.Vector3(5, 0.3, -9));
  const offset = position.clone().sub(target);
  keepOnDesk(position, target);
  expect(target.toArray()).toEqual([DESK.w / 2, DESK.top, ROOM.deskBackZ]);
  // the view only slid: the camera is where it was from the point looked at
  const now = position.clone().sub(target);
  expect(now.x).toBeCloseTo(offset.x, 9);
  expect(now.z).toBeCloseTo(offset.z, 9);
});

test("on the desk, the point looked at and the camera stay as they are", () => {
  const position = HOME.clone();
  const target = LOOK.clone();
  keepOnDesk(position, target);
  expect(position.toArray()).toEqual(HOME.toArray());
  expect(target.toArray()).toEqual(LOOK.toArray());
});

test("the camera never sinks below its least height over the desk", () => {
  // nearly level with the desk, and right down on it
  [new THREE.Vector3(0, DESK.top + 0.05, 2), new THREE.Vector3(0, DESK.top, 0)].forEach((p) => {
    const position = p.clone();
    const target = LOOK.clone();
    keepOnDesk(position, target);
    expect(position.y - target.y).toBeCloseTo(MIN_HEIGHT, 9);
  });
});

test("the farthest view is further back on a tall screen", () => {
  expect(farthest(16 / 9)).toBeCloseTo(HOME.distanceTo(LOOK), 9);
  expect(farthest(9 / 19.5)).toBeGreaterThan(farthest(16 / 9) * 2);
});

test("come down over the album, its page fills the box it is to fill", () => {
  const view = { left: 0, top: 0, width: 412, height: 915 };
  const box = { left: 40, top: 200, width: 330, height: 440 };
  const centre = new THREE.Vector3(0.1, DESK.top + 0.034, 0.2);
  const pageDepth = 0.64;
  const { position, target } = overAlbum({ centre, pageDepth, view, box, fov: 42 });
  const camera = new THREE.PerspectiveCamera(42, view.width / view.height, 0.01, 50);
  camera.position.copy(position);
  camera.lookAt(target);
  camera.updateMatrixWorld();
  const toScreen = (p: THREE.Vector3) => {
    const v = p.clone().project(camera);
    return { x: ((v.x + 1) / 2) * view.width, y: ((1 - v.y) / 2) * view.height };
  };
  // the page's far and near edges at the box's top and bottom, its middle the box's middle
  const far = toScreen(centre.clone().setZ(centre.z - pageDepth / 2));
  const near = toScreen(centre.clone().setZ(centre.z + pageDepth / 2));
  const mid = toScreen(centre);
  expect(far.y).toBeCloseTo(box.top, -0.5);
  expect(near.y).toBeCloseTo(box.top + box.height, -0.5);
  expect(mid.x).toBeCloseTo(box.left + box.width / 2, -0.5);
  // straight down, from above
  expect(position.y).toBeGreaterThan(target.y);
  expect(Math.abs(position.x - target.x)).toBeLessThan(1e-9);
});
