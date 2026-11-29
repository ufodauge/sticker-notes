import * as THREE from "three";
import { DESK, ROOM } from "./layout.ts";

// The camera's rules over the 3D desk (pure: three.js's math only, no renderer, no DOM). Seen
// from above at a steep slant, as one sitting at the desk; no turning round, only coming closer
// and moving across, never off the desk and never down into it.

// a box on the screen, in the page's pixels
export type ScreenBox = {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
};

// the camera never comes lower than this over the desk
export const MIN_HEIGHT = 0.6;

// where the desk is first seen from, and the point looked at
export const HOME = new THREE.Vector3(0, DESK.top + 3.1, ROOM.deskFrontZ + 1.1);
export const LOOK = new THREE.Vector3(0, DESK.top, ROOM.deskCentreZ - 0.2);

// never wandering off the desk: the point looked at is put back on the desk's top, within its
// edges (the camera moving with it), and the camera kept above it. Both are changed in place
export function keepOnDesk(position: THREE.Vector3, target: THREE.Vector3): void {
  const cx = THREE.MathUtils.clamp(target.x, -DESK.w / 2, DESK.w / 2);
  const cz = THREE.MathUtils.clamp(target.z, ROOM.deskBackZ, ROOM.deskFrontZ);
  position.x += cx - target.x;
  position.y += DESK.top - target.y;
  position.z += cz - target.z;
  target.set(cx, DESK.top, cz);
  const back = position.clone().sub(target);
  if (back.y < MIN_HEIGHT) {
    const away = back.y > 0.01 ? back : HOME.clone().sub(target);
    position.copy(target).add(away.multiplyScalar(MIN_HEIGHT / away.y));
  }
}

// the farthest the camera goes: the whole desk fits across (further back on a tall screen)
export const farthest = (aspect: number): number =>
  HOME.distanceTo(LOOK) * Math.max(1, 1.15 / aspect);

// The camera over the open album: looking straight down (a hair from the front, so the far edge
// is the top), from as high as makes a page (`pageDepth` deep, its middle at `centre`) as tall on
// the screen as `box`, shifted so the page lies where the box is. `view` is the canvas's box,
// `fov` the camera's vertical field of view in degrees.
export function overAlbum(o: {
  readonly centre: THREE.Vector3;
  readonly pageDepth: number;
  readonly view: ScreenBox;
  readonly box: ScreenBox;
  readonly fov: number;
}): { readonly position: THREE.Vector3; readonly target: THREE.Vector3 } {
  const perPx = o.pageDepth / o.box.height;
  const height = (o.view.height * perPx) / (2 * Math.tan(THREE.MathUtils.degToRad(o.fov) / 2));
  const target = o.centre
    .clone()
    .add(
      new THREE.Vector3(
        (o.view.left + o.view.width / 2 - (o.box.left + o.box.width / 2)) * perPx,
        0,
        (o.view.top + o.view.height / 2 - (o.box.top + o.box.height / 2)) * perPx,
      ),
    );
  return { position: target.clone().add(new THREE.Vector3(0, height, height * 0.001)), target };
}
