import * as THREE from "three";

// Soft dark patches where things meet what they stand on (light from the room reaches less under
// and right beside them): a blurred rectangle drawn once, laid under each. Cheap, so on every
// device.

export type Contacts = {
  // a patch for a thing `w` by `d` (it spreads a little past), as dark as `strength`; lying flat
  // at its origin, not a thing to tap
  readonly patch: (w: number, d: number, strength: number) => THREE.Mesh;
  // the patches in a scene (debug: the bench turns them off and on)
  readonly within: (scene: THREE.Object3D) => readonly THREE.Object3D[];
  readonly dispose: () => void;
};

const blurredRect = (): THREE.CanvasTexture => {
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 128;
  const g = c.getContext("2d");
  if (g) {
    // an alpha map (white: dark): the rectangle is drawn off the canvas, only its blurred
    // shadow falls on it
    g.fillStyle = "#000000";
    g.fillRect(0, 0, 128, 128);
    g.shadowColor = "#ffffff";
    g.shadowBlur = 20;
    g.shadowOffsetX = 256;
    g.fillStyle = "#ffffff";
    g.fillRect(28 - 256, 28, 72, 72);
  }
  return new THREE.CanvasTexture(c);
};

export function createContacts(): Contacts {
  const map = blurredRect();
  const made: THREE.Mesh[] = [];
  return {
    patch: (w, d, strength) => {
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(w * 1.6, d * 1.6),
        new THREE.MeshBasicMaterial({
          color: "#000000",
          alphaMap: map,
          transparent: true,
          opacity: strength,
          depthWrite: false,
          toneMapped: false,
        }),
      );
      m.rotation.x = -Math.PI / 2;
      m.position.y = 0.002;
      m.renderOrder = -1;
      m.raycast = () => undefined;
      made.push(m);
      return m;
    },
    within: (scene) => {
      const found: THREE.Object3D[] = [];
      scene.traverse((o) => {
        if (made.includes(o as THREE.Mesh)) found.push(o);
      });
      return found;
    },
    dispose: () => {
      made.forEach((m) => {
        m.geometry.dispose();
        (m.material as THREE.Material).dispose();
      });
      map.dispose();
    },
  };
}
