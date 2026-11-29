import * as THREE from "three";
import { DESK, ROOM, WINDOW } from "./layout.ts";
import type { ModelName } from "./room-assets.ts";

// What stands in for a thing of the room whose file (public/room/, made by `vp run gen:room` from
// scripts/room-assets/) is missing or failed: a plain box of its size, in its place by the
// conventions of docs/room-assets.md (origin, axes), with only what the scene moves or needs:
// the laptop's lid on its hinge, the desk's top (the desk's wood is laid on it). The files are
// the things' looks; these only keep the room whole and working without them.

const plain = (colour: string) => new THREE.MeshStandardMaterial({ color: colour, roughness: 0.8 });

const box = (
  size: readonly [number, number, number],
  at: readonly [number, number, number],
  material: THREE.Material,
  name = "",
): THREE.Mesh => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(...size), material);
  m.position.set(...at);
  m.name = name;
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
};

const group = (...parts: readonly THREE.Object3D[]): THREE.Group => {
  const g = new THREE.Group();
  parts.forEach((p) => g.add(p));
  return g;
};

// the desk's front (the apron) from its top's middle, where the drawer's front lies just before
const FRONT = ROOM.deskFrontZ - ROOM.deskCentreZ;

export const STAND_INS: { readonly [N in ModelName]: () => THREE.Group } = {
  // the top (its middle the origin, the stickers lie on it), and under it the body down to the
  // floor, its front just behind the drawer's front (the drawer slides out of it)
  desk: () =>
    group(
      box([DESK.w + 0.2, 0.06, DESK.d + 0.2], [0, -0.03, 0], plain("#a2704a"), "top"),
      box(
        [DESK.w + 0.1, DESK.top - 0.06, FRONT * 2],
        [0, -(DESK.top + 0.06) / 2, 0],
        plain("#8a5a36"),
      ),
    ),
  // the base and the lid, hinged at its back edge (the scene turns it open and shut)
  laptop: () => {
    const metal = plain("#c9ccd1");
    const lid = group(box([0.62, 0.012, 0.42], [0, 0.006, 0.21], metal));
    lid.name = "lid";
    lid.position.set(0, 0.02, -0.21);
    return group(box([0.62, 0.02, 0.42], [0, 0.01, 0], metal), lid);
  },
  // the pot on the window seat
  plant: () => group(box([0.4, 0.42, 0.4], [0, 0.21, 0], plain("#b5643c"))),
  // a post as tall as the lamp; it casts no shadow (the bulb, 0.62 up, is just over it)
  lamp: () => {
    const post = box([0.12, 0.6, 0.12], [0, 0.3, 0], plain("#2f3a33"));
    post.castShadow = false;
    return group(post);
  },
  // the stand's foot: the spines stand on it
  "book-stand": () => group(box([0.5, 0.01, 0.25], [0, 0.005, 0], plain("#3a3f44"))),
  // the sill under the opening (the window itself open: the sun comes through)
  "window-frame": () =>
    group(box([WINDOW.w, 0.1, 0.1], [0, -WINDOW.h / 2 - 0.05, 0], plain("#f5f2ec"))),
};
