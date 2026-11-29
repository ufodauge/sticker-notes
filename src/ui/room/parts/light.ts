import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { roomLightAt, type Weather } from "../../../core/daylight.ts";
import { DESK, ROOM, WINDOW } from "../layout.ts";

// The room's light: the sky (and what the sunlit room throws back up), the sun through the window,
// the desk lamp at night, all set by the hour, the month and the weather (core/daylight.ts: every
// quantity drifts, so dawn and dusk pass through their colours rather than switching). Soft
// reflections from a plain room's light, prefiltered once; not on a weak device.

export type RoomLights = {
  // the lamp's bulb: it goes where the lamp is (the lamp's model carries it)
  readonly bulb: THREE.PointLight;
  // the lights, to be seen while the room loads too
  readonly all: readonly THREE.Light[];
  // how much the lamp is on (0..1)
  readonly lampOn: () => number;
  readonly set: (hour: number, month: number, weather: Weather) => void;
  readonly dispose: () => void;
};

export function createLights(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  o: {
    readonly light: boolean;
    // the sky seen through the window
    readonly sky: THREE.MeshBasicMaterial;
  },
): RoomLights {
  const hemi = new THREE.HemisphereLight("#dfe8f5", "#6b4a33", 0.6);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight("#fff2d6", 2.5);
  sun.castShadow = true;
  sun.shadow.mapSize.set(o.light ? 512 : 2048, o.light ? 512 : 2048);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.02;
  scene.add(sun);
  scene.add(sun.target);
  sun.target.position.set(0, DESK.top, ROOM.deskCentreZ);
  // what the sun's shadows are drawn over: the window seat, the desk and the floor in sight (the
  // shadow map's pixels spread over this and no more)
  const shadowed = new THREE.Box3(
    new THREE.Vector3(-2.4, 0, ROOM.wallZ - 0.2),
    new THREE.Vector3(2.4, WINDOW.y + WINDOW.h / 2 + 0.15, ROOM.roomWallZ + 6),
  );
  const fitShadow = () => {
    const look = new THREE.Matrix4().lookAt(sun.position, sun.target.position, sun.up);
    const [ax, ay, az] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    look.extractBasis(ax, ay, az);
    const corners = Array.from({ length: 8 }, (_, i) =>
      new THREE.Vector3(
        i & 1 ? shadowed.max.x : shadowed.min.x,
        i & 2 ? shadowed.max.y : shadowed.min.y,
        i & 4 ? shadowed.max.z : shadowed.min.z,
      ).sub(sun.position),
    );
    const xs = corners.map((c) => c.dot(ax));
    const ys = corners.map((c) => c.dot(ay));
    const ds = corners.map((c) => -c.dot(az));
    const cam = sun.shadow.camera;
    cam.left = Math.min(...xs) - 0.05;
    cam.right = Math.max(...xs) + 0.05;
    cam.bottom = Math.min(...ys) - 0.05;
    cam.top = Math.max(...ys) + 0.05;
    cam.near = Math.max(0.05, Math.min(...ds) - 0.5);
    cam.far = Math.max(...ds) + 0.5;
    cam.updateProjectionMatrix();
  };
  // the desk lamp's bulb: a bulb's falloff, its shadows drawn only while it is on; by default a
  // little over the lamp's foot (a lamp's file may say where, its `light` node)
  const bulb = new THREE.PointLight("#ffc98a", 0, 5, 2);
  bulb.position.set(0, 0.62, 0);
  bulb.castShadow = !o.light;
  bulb.shadow.mapSize.set(512, 512);
  bulb.shadow.bias = -0.002;
  bulb.shadow.radius = 3;
  // what is right at the bulb (a stem under it) casts no shadow
  bulb.shadow.camera.near = 0.1;
  const pmrem = o.light ? null : new THREE.PMREMGenerator(renderer);
  const envMap = pmrem?.fromScene(new RoomEnvironment(), 0.04).texture ?? null;
  scene.environment = envMap;

  const bounceDark = new THREE.Color("#3a2a20");
  const bounceLit = new THREE.Color("#b98458");
  const lampOn = { now: 0 };
  const rgb = (c: THREE.Color, [r, g, b]: readonly [number, number, number]) =>
    c.setRGB(r, g, b, THREE.SRGBColorSpace);

  return {
    bulb,
    all: [hemi, sun, bulb],
    lampOn: () => lampOn.now,
    set: (hour, month, weather) => {
      const l = roomLightAt(hour * 60, month, weather);
      // from outside the window: always from the window's side (behind the room's wall the sun
      // is in the wall's shadow anyway), never from under the horizon
      const [tx, ty, tz] = l.toward;
      const dir = new THREE.Vector3(tx, Math.max(0.06, ty), Math.min(-0.3, -tz)).normalize();
      sun.position.copy(sun.target.position).addScaledVector(dir, 7);
      sun.intensity = 3.2 * l.sun;
      rgb(sun.color, l.sunColour);
      sun.shadow.intensity = l.shadow;
      // a low sun and cloud blur the shadows' edges
      sun.shadow.radius = 1.5 + 5 * l.softness;
      // no shadow drawn for a sun that is not there
      sun.shadow.autoUpdate = l.sun > 0.002;
      sun.shadow.needsUpdate = true;
      fitShadow();
      // the sky's light (some of it is the environment's, where there is one); the sunlit desk
      // and floor throw a warm light back up
      hemi.intensity = l.ambient * (envMap ? 0.7 : 0.85);
      rgb(hemi.color, l.ambientColour);
      hemi.groundColor.copy(bounceDark).lerp(bounceLit, Math.min(1, l.sun * 0.8 + l.warm * 0.2));
      scene.environmentIntensity = 0.15 * l.ambient;
      bulb.intensity = 1.7 * l.lamp;
      lampOn.now = l.lamp;
      bulb.shadow.autoUpdate = l.lamp > 0.02;
      bulb.shadow.needsUpdate = true;
      // the eye opens up in the dark
      renderer.toneMappingExposure = 1 + 0.4 * l.dim;
      // the sky in the window; seen through it, the outside is all sky
      rgb(o.sky.color, l.sky);
      scene.background = o.sky.color.clone();
    },
    dispose: () => {
      envMap?.dispose();
      pmrem?.dispose();
    },
  };
}
