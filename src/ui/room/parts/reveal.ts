import * as THREE from "three";
import { DESK, ROOM } from "../layout.ts";

// While the room's files load, only the album is seen, lying on a plain desk of the desk's colour
// (lit as the room will be); then the room is shown round it: the last frame with only the album
// is laid over it as a veil, and fades away (at once with reduced motion).

export type Reveal = {
  readonly shown: () => boolean;
  // the room shown: `draw` draws the frame with only the album, to be laid over it
  readonly show: (draw: () => void) => void;
};

// the layer of what is seen while the room loads
const LOADING = 2;

export function createReveal(o: {
  readonly scene: THREE.Scene;
  readonly camera: THREE.Camera;
  readonly host: HTMLElement;
  readonly canvas: HTMLCanvasElement;
  // seen while loading: the album and the lights
  readonly seen: readonly THREE.Object3D[];
  readonly reduced: () => boolean;
}): Reveal {
  const cover = new THREE.Mesh(
    new THREE.PlaneGeometry(40, 40),
    new THREE.MeshStandardMaterial({ color: "#a2704a", roughness: 0.75 }),
  );
  cover.rotation.x = -Math.PI / 2;
  cover.position.set(0, DESK.top - 0.001, ROOM.deskCentreZ);
  cover.receiveShadow = true;
  cover.layers.set(LOADING);
  o.scene.add(cover);
  o.seen.forEach((s) => s.traverse((x) => x.layers.enable(LOADING)));
  o.camera.layers.set(LOADING);
  const state = { shown: false };
  return {
    shown: () => state.shown,
    show: (draw) => {
      draw();
      const veil = document.createElement("canvas");
      veil.width = o.canvas.width;
      veil.height = o.canvas.height;
      veil.getContext("2d")?.drawImage(o.canvas, 0, 0);
      Object.assign(veil.style, {
        position: "absolute",
        inset: "0",
        width: "100%",
        height: "100%",
        pointerEvents: "none",
        transition: "opacity 700ms ease-out",
      });
      o.host.append(veil);
      o.camera.layers.set(0);
      state.shown = true;
      const gone = () => veil.remove();
      if (o.reduced()) gone();
      else {
        requestAnimationFrame(() => {
          veil.style.opacity = "0";
        });
        veil.addEventListener("transitionend", gone, { once: true });
        setTimeout(gone, 1200);
      }
    },
  };
}
