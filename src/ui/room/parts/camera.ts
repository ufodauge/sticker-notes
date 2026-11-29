import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { farthest, HOME, keepOnDesk, LOOK } from "../camera-rig.ts";

// The camera over the desk (its rules: camera-rig.ts). The controls only come closer (wheel,
// pinch: toward the pointer, the point looked at staying on the desk's top); moving across is a
// drag of the desk itself (input.ts). Close over the album the camera is the room's own: it flies
// down to the album and back up to where it was.

export type CameraRig = {
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: OrbitControls;
  // the view slid along the desk by `by` (kept on the desk)
  readonly slide: (by: THREE.Vector3) => void;
  // close over the album (the 2D album lies over it then)
  readonly close: () => boolean;
  // flies down to `pos`, looking at `target`, and stays close
  readonly comeDown: (pos: THREE.Vector3, target: THREE.Vector3, arrived: () => void) => void;
  // flies back to where it was before coming down
  readonly goBack: (arrived: () => void) => void;
  readonly flying: () => boolean;
  // the screen's new size; the whole desk fits across at the farthest
  readonly resize: (w: number, h: number) => void;
  // a step of the flight, or of the controls' easing; true while the camera moves
  readonly update: () => boolean;
  readonly dispose: () => void;
};

const FLY_MS = 700;

export function createCameraRig(
  dom: HTMLElement,
  w: number,
  h: number,
  // the camera moved (the controls turned, the view slid)
  moved: () => void,
): CameraRig {
  const camera = new THREE.PerspectiveCamera(42, w / h, 0.1, 50);
  camera.position.copy(HOME);
  const controls = new OrbitControls(camera, dom);
  controls.target.copy(LOOK);
  controls.enableRotate = false;
  controls.enablePan = false;
  controls.screenSpacePanning = false;
  controls.zoomToCursor = true;
  controls.minDistance = 0.9;
  controls.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_PAN };
  controls.enableDamping = true;
  const keepView = () => keepOnDesk(camera.position, controls.target);
  controls.addEventListener("change", keepView);
  controls.addEventListener("change", moved);
  controls.addEventListener("start", moved);
  controls.update();

  const zoom = {
    close: false,
    saved: { pos: new THREE.Vector3(), target: new THREE.Vector3() },
    sized: false,
  };
  const fly = {
    active: false,
    start: 0,
    from: { pos: new THREE.Vector3(), target: new THREE.Vector3() },
    to: { pos: new THREE.Vector3(), target: new THREE.Vector3() },
    look: new THREE.Vector3(),
    arrived: () => undefined as void,
  };
  const flyTo = (pos: THREE.Vector3, target: THREE.Vector3, arrived: () => void) => {
    fly.from.pos.copy(camera.position);
    fly.from.target.copy(fly.active ? fly.look : controls.target);
    fly.to.pos.copy(pos);
    fly.to.target.copy(target);
    fly.start = performance.now();
    fly.arrived = arrived;
    fly.active = true;
    moved();
  };

  return {
    camera,
    controls,
    slide: (by) => {
      camera.position.add(by);
      controls.target.add(by);
      keepView();
      moved();
    },
    close: () => zoom.close,
    comeDown: (pos, target, arrived) => {
      if (!zoom.close) {
        zoom.saved.pos.copy(camera.position);
        zoom.saved.target.copy(controls.target);
      }
      zoom.close = true;
      controls.enabled = false;
      flyTo(pos, target, arrived);
    },
    goBack: (arrived) => {
      if (!zoom.close) {
        arrived();
        return;
      }
      flyTo(zoom.saved.pos, zoom.saved.target, () => {
        camera.position.copy(zoom.saved.pos);
        controls.target.copy(zoom.saved.target);
        zoom.close = false;
        controls.enabled = true;
        controls.update();
        arrived();
      });
    },
    flying: () => fly.active,
    resize: (width, height) => {
      camera.aspect = width / height;
      // the whole desk fits across at the farthest (further back on a tall screen); closer is a
      // pinch or a turn of the wheel
      const far = farthest(camera.aspect);
      controls.maxDistance = far;
      const back = camera.position.clone().sub(controls.target);
      if (!zoom.close && (back.length() > far || !zoom.sized))
        camera.position.copy(controls.target).add(back.setLength(far));
      zoom.sized = true;
      camera.updateProjectionMatrix();
      moved();
    },
    update: () => {
      if (fly.active) {
        const k = Math.min(1, (performance.now() - fly.start) / FLY_MS);
        const ease = k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2;
        camera.position.lerpVectors(fly.from.pos, fly.to.pos, ease);
        camera.lookAt(fly.look.lerpVectors(fly.from.target, fly.to.target, ease));
        if (k >= 1) {
          fly.active = false;
          fly.arrived();
        }
        return true;
      }
      return !zoom.close && controls.update();
    },
    dispose: () => controls.dispose(),
  };
}
