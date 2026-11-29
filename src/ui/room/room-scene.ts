import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { roomLightAt, type Weather } from "../../core/daylight.ts";
import type { Sticker } from "../../core/payload.ts";
import { roomAssets } from "./room-assets.ts";
import { createDeskStickers, fromDesk } from "./room-stickers.ts";
import {
  ALBUM_PAGE,
  DRAWER_PULL,
  makeDrawerBox,
  makePocket,
  paintAlbumPages,
  type RoomContent,
} from "./room-things.ts";

// The 3D desk, the app's desk at `/` (desk-choice.ts falls back to the flat one where it cannot
// be drawn well; `?room` asks for it outright): the desk seen from above at a slant, in three
// dimensions. On it, on a grid, things that can be moved about: open albums, a laptop whose lid
// opens and shuts; beside it a bookshelf the albums are taken from and put back on; at the back a
// window with a plant, the sun coming in by the hour and the time of year, and the weather
// outside. Everything is drawn from code; a designer's file takes a drawn thing's place when there
// is one (room-assets.ts, docs/room-assets.md).

export type { Weather };

export type RoomOptions = {
  // lighter drawing for a weak device: no shadows, fewer pixels
  readonly light: boolean;
  // the real album (the first) tapped on the desk: to come close and work on it
  readonly onAlbum?: () => void;
  // a tap into the open drawer
  readonly onDrawer?: () => void;
  readonly onPocket?: () => void;
  // a tap on a sticker stuck on the desk (its placement's ID), or on anything else (null)
  readonly onDeskSticker?: (placementId: string | null) => void;
  // a sticker stuck on the desk slid to a new place (as fractions of the flat desk)
  readonly onDeskMoved?: (
    placementId: string,
    at: { readonly u: number; readonly v: number },
  ) => void;
  // the room shown whole: the files the manifest lists have loaded (or failed, or were waited
  // for long enough). Until then only the album is seen, on a plain desk
  readonly onReady?: () => void;
};

// a box on the screen, in the page's pixels
export type ScreenBox = {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
};

// what a test (or anyone) can point at on the screen
type RoomThing =
  | "album"
  | "spine"
  | "drawer"
  | "drawer-inside"
  | "pocket"
  | `desk-sticker:${string}`;

export type Room = {
  readonly setTime: (hour: number, month: number) => void;
  readonly setWeather: (w: Weather) => void;
  readonly setEditing: (on: boolean) => void;
  readonly setContent: (c: RoomContent) => void;
  // the camera comes down over the real album until its spread fills `box`; false when it is
  // not on the desk
  readonly zoomIn: (box: ScreenBox, arrived: () => void) => boolean;
  // back to where the desk was seen from before
  readonly zoomOut: (arrived: () => void) => void;
  // where a thing is on the screen (page pixels), if it is there
  readonly where: (thing: RoomThing) => { readonly x: number; readonly y: number } | null;
  readonly drawerOpen: () => boolean;
  // the placements of the stickers stuck on the desk that are drawn (for tests)
  readonly deskStickers: () => readonly string[];
  // how many stickers are in flight (for tests)
  readonly flights: () => number;
  // the selected desk sticker (a placement's ID) is lifted a little
  readonly setSelected: (placementId: string | null) => void;
  // a sticker has landed (feedback.ts): into the pocket from above, into the drawer, or pressed
  // down on the desk; each a short flight or settling (none with reduced motion)
  readonly landed: (effect: string, stickerId: string, sticker: Sticker | undefined) => void;
  // a desk sticker thrown away: it hops into the drawer, then `done`
  readonly discard: (placementId: string, done: () => void) => void;
  // where a point of the screen lies on the desk's top, as on the flat desk (0..1 each way)
  readonly deskPoint: (x: number, y: number) => { readonly u: number; readonly v: number } | null;
  // where the camera is and what it looks at (for tests)
  readonly camera: () => {
    readonly position: readonly [number, number, number];
    readonly target: readonly [number, number, number];
  };
  // frames per second over the last second (to tell a weak device)
  readonly fps: () => number;
  // milliseconds a frame takes to draw with the effects so far turned on one by one (debug: the
  // cost of each)
  readonly bench: () => Readonly<Record<string, number>>;
  readonly dispose: () => void;
};

// the desk's grid: cells of 0.25 (a quarter of the desk's depth unit)
const CELL = 0.25;
const COLS = 12;
const ROWS = 6;
const DESK = { w: COLS * CELL, d: ROWS * CELL, top: 0.75 };

type Footprint = { readonly cols: number; readonly rows: number };
type Item = {
  readonly id: string;
  readonly object: THREE.Object3D;
  readonly size: Footprint;
  readonly cell: { col: number; row: number };
  readonly kind: "album" | "laptop" | "mug" | "lamp" | "pocket";
};

const wood = (base: string, dark: string, w = 512, h = 256): THREE.CanvasTexture => {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d");
  if (g) {
    g.fillStyle = base;
    g.fillRect(0, 0, w, h);
    Array.from({ length: 90 }, (_, i) => i).forEach((i) => {
      const y = (i / 90) * h + Math.sin(i * 7.3) * 3;
      g.strokeStyle = dark;
      g.globalAlpha = 0.08 + ((i * 37) % 10) / 80;
      g.lineWidth = 1 + ((i * 13) % 3);
      g.beginPath();
      g.moveTo(0, y);
      Array.from({ length: 9 }, (_, k) => k).forEach((k) =>
        g.lineTo((k / 8) * w, y + Math.sin(k * 1.7 + i) * 2.5),
      );
      g.stroke();
    });
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  return t;
};

// the album's paper: a fine grid, with a few stickers (dots of colour) stuck on
const pageTexture = (seed: number): THREE.CanvasTexture => {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 340;
  const g = c.getContext("2d");
  if (g) {
    g.fillStyle = "#ffffff";
    g.fillRect(0, 0, 256, 340);
    g.strokeStyle = "#e4e4e4";
    Array.from({ length: 20 }, (_, i) => i).forEach((i) => {
      g.beginPath();
      g.moveTo(i * 13, 0);
      g.lineTo(i * 13, 340);
      g.moveTo(0, i * 17);
      g.lineTo(256, i * 17);
      g.stroke();
    });
    const colours = ["#e85d75", "#5db7e8", "#8ccf5d", "#f2c14e", "#a47be0"];
    Array.from({ length: 3 }, (_, i) => i).forEach((i) => {
      const x = 40 + ((seed * 97 + i * 71) % 170);
      const y = 50 + ((seed * 53 + i * 113) % 230);
      g.fillStyle = "#ffffff";
      g.beginPath();
      g.arc(x, y, 24, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = colours[(seed + i) % colours.length] ?? "#e85d75";
      g.beginPath();
      g.arc(x, y, 20, 0, Math.PI * 2);
      g.fill();
    });
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
};

const COVERS = ["#34475f", "#7a3b3b", "#3f6b4a", "#6b5a8a", "#b0813a"];

function makeAlbum(seed: number): THREE.Group {
  const g = new THREE.Group();
  const cover = new THREE.Mesh(
    new THREE.BoxGeometry(0.98, 0.02, 0.68),
    new THREE.MeshStandardMaterial({ color: COVERS[seed % COVERS.length], roughness: 0.8 }),
  );
  cover.position.y = 0.01;
  cover.castShadow = true;
  cover.receiveShadow = true;
  g.add(cover);
  [-1, 1].forEach((side) => {
    const page = new THREE.Mesh(
      new THREE.BoxGeometry(0.46, 0.012, 0.64),
      new THREE.MeshStandardMaterial({ map: pageTexture(seed * 2 + side), roughness: 0.95 }),
    );
    page.name = side < 0 ? "page-left" : "page-right";
    page.position.set(side * 0.235, 0.028, 0);
    page.rotation.z = side * -0.04;
    page.castShadow = true;
    page.receiveShadow = true;
    g.add(page);
  });
  return g;
}

function makeLaptop(): { group: THREE.Group; lid: THREE.Group; screen: THREE.Mesh } {
  const group = new THREE.Group();
  const metal = new THREE.MeshStandardMaterial({
    color: "#c9ccd1",
    metalness: 0.6,
    roughness: 0.35,
  });
  const base = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.02, 0.42), metal);
  base.position.y = 0.01;
  base.castShadow = true;
  group.add(base);
  const keys = new THREE.Mesh(
    new THREE.PlaneGeometry(0.54, 0.22),
    new THREE.MeshStandardMaterial({ color: "#2a2c30", roughness: 0.9 }),
  );
  keys.rotation.x = -Math.PI / 2;
  keys.position.set(0, 0.021, -0.04);
  group.add(keys);
  // the lid hinges at the back edge
  const lid = new THREE.Group();
  lid.name = "lid";
  lid.position.set(0, 0.02, -0.21);
  const shell = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.012, 0.42), metal);
  shell.position.set(0, 0.006, 0.21);
  shell.castShadow = true;
  lid.add(shell);
  const screen = new THREE.Mesh(
    new THREE.PlaneGeometry(0.56, 0.36),
    new THREE.MeshStandardMaterial({ color: "#0d1117", emissive: "#b9c9dc", emissiveIntensity: 0 }),
  );
  screen.name = "screen";
  screen.rotation.x = Math.PI / 2;
  screen.position.set(0, -0.001, 0.21);
  lid.add(screen);
  group.add(lid);
  return { group, lid, screen };
}

function makePlant(): THREE.Group {
  const g = new THREE.Group();
  const pot = new THREE.Mesh(
    new THREE.CylinderGeometry(0.16, 0.12, 0.28, 20),
    new THREE.MeshStandardMaterial({ color: "#b5643c", roughness: 0.9 }),
  );
  pot.position.y = 0.14;
  pot.castShadow = true;
  g.add(pot);
  const leaf = new THREE.MeshStandardMaterial({
    color: "#3e7d3a",
    roughness: 0.7,
    side: THREE.DoubleSide,
  });
  Array.from({ length: 14 }, (_, i) => i).forEach((i) => {
    const blade = new THREE.Mesh(new THREE.CircleGeometry(0.09, 10), leaf);
    const a = (i / 14) * Math.PI * 2;
    const h = 0.32 + ((i * 7) % 5) * 0.07;
    blade.position.set(Math.cos(a) * 0.12, h, Math.sin(a) * 0.12);
    blade.scale.set(0.7, 1.4, 1);
    blade.lookAt(Math.cos(a) * 0.6, h + 0.3, Math.sin(a) * 0.6);
    blade.castShadow = true;
    g.add(blade);
  });
  return g;
}

// a soft dark patch, for where a thing meets the surface it stands on (light from the room
// reaches less under and right beside it): a blurred rectangle, drawn once
const contactTexture = (): THREE.CanvasTexture => {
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

// the layer of what is seen while the room loads (the album, on a plain desk)
const LOADING = 2;
// the files are waited for this long at most before the room is shown anyway
const WAIT_MS = 5000;
// the camera never comes lower than this over the desk
const MIN_HEIGHT = 0.6;

export function createRoom(host: HTMLElement, options: RoomOptions): Room {
  const renderer = new THREE.WebGLRenderer({ antialias: !options.light });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, options.light ? 1 : 2));
  renderer.setSize(host.clientWidth, host.clientHeight);
  renderer.shadowMap.enabled = !options.light;
  // shadows are drawn again only when something moved (see tick), not every frame
  renderer.shadowMap.autoUpdate = false;
  // filtered shadows, their edge softness set per light (shadow.radius)
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  host.append(renderer.domElement);
  // models and textures from files, where a designer has made them
  const assets = roomAssets(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#2b2420");

  // where things are: the desk pushed against the wall under a big window
  const deskBackZ = -1.0;
  // the room's wall runs just behind the desk; in it, a window seat: a recess whose side walls
  // narrow toward the back, with a seat at about the desk's height and the window at its back.
  // The desk is pushed up against the seat; the plant stands on the seat
  const roomWallZ = deskBackZ - 0.02;
  const seatDepth = 0.9;
  const wallZ = roomWallZ - seatDepth;
  const seatFront = DESK.w + 0.1;
  const seatBack = seatFront * 0.68;
  const seatTop = DESK.top - 0.05;
  const WALL_H = 6;
  const deskCentreZ = deskBackZ + 0.05 + DESK.d / 2;
  const deskFrontZ = deskBackZ + 0.1 + DESK.d;

  // seen from above at a steep slant, as one sitting at the desk; no turning round, only
  // coming closer (pinch, wheel) and moving across (drag)
  const camera = new THREE.PerspectiveCamera(42, host.clientWidth / host.clientHeight, 0.1, 50);
  const home = new THREE.Vector3(0, DESK.top + 3.1, deskFrontZ + 1.1);
  camera.position.copy(home);
  // the controls only come closer (wheel, pinch: toward the pointer, the point looked at staying
  // on the desk's surface); moving across is a drag of the desk itself (below)
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, DESK.top, deskCentreZ - 0.2);
  controls.enableRotate = false;
  controls.enablePan = false;
  controls.screenSpacePanning = false;
  controls.zoomToCursor = true;
  controls.minDistance = 0.9;
  controls.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_PAN };
  controls.enableDamping = true;
  // never wandering off the desk: the point looked at lies on the desk's top, within its edges,
  // and the camera stays above it
  const keepOnDesk = () => {
    const t = controls.target;
    const cx = THREE.MathUtils.clamp(t.x, -DESK.w / 2, DESK.w / 2);
    const cz = THREE.MathUtils.clamp(t.z, deskBackZ, deskFrontZ);
    camera.position.x += cx - t.x;
    camera.position.y += DESK.top - t.y;
    camera.position.z += cz - t.z;
    t.set(cx, DESK.top, cz);
    const back = camera.position.clone().sub(t);
    if (back.y < MIN_HEIGHT) {
      const away = back.y > 0.01 ? back : home.clone().sub(t);
      camera.position.copy(t).add(away.multiplyScalar(MIN_HEIGHT / away.y));
    }
  };
  controls.addEventListener("change", keepOnDesk);
  controls.update();

  // the floor, in the room only: through the window there is only the sky
  const floorMat = new THREE.MeshStandardMaterial({
    map: wood("#6b4a33", "#3a2618"),
    roughness: 0.85,
  });
  assets.texture("floor-wood", floorMat);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(12, 6), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.z = roomWallZ + 3;
  floor.receiveShadow = true;
  scene.add(floor);
  const wallMat = new THREE.MeshStandardMaterial({ color: "#e9e2d6", roughness: 0.95 });
  assets.texture("wall", wallMat);
  // the room's wall, on both sides of the recess
  [
    [-5, -seatFront / 2],
    [seatFront / 2, 5],
  ].forEach(([x0 = 0, x1 = 0]) => {
    // solid back to the window's line (the recess is cut into it), and taller than where one
    // looks from, so nothing is seen over it
    const m = new THREE.Mesh(
      new THREE.BoxGeometry(x1 - x0, WALL_H, roomWallZ - wallZ + 0.1),
      wallMat,
    );
    m.position.set((x0 + x1) / 2, WALL_H / 2, (roomWallZ + wallZ) / 2);
    // the sun comes in through the window only
    m.receiveShadow = true;
    m.castShadow = true;
    scene.add(m);
  });
  // the recess's side walls, closing in toward the window
  const slant = (seatFront - seatBack) / 2;
  const sideLength = Math.hypot(slant, seatDepth);
  [-1, 1].forEach((side) => {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(0.08, WALL_H, sideLength), wallMat);
    wall.position.set(
      (side * (seatFront / 2 + seatBack / 2)) / 2,
      WALL_H / 2,
      (roomWallZ + wallZ) / 2,
    );
    wall.rotation.y = Math.atan2(side * slant, seatDepth);
    wall.receiveShadow = true;
    wall.castShadow = true;
    scene.add(wall);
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
  seat.receiveShadow = true;
  seat.castShadow = true;
  scene.add(seat);
  // the window at the recess's back: from just above the seat up, its frame throwing a cross
  // over the seat and the desk
  const win = { x: 0, y: seatTop + 1.0, w: seatBack - 0.04, h: 1.8 };
  const above = new THREE.Mesh(
    new THREE.BoxGeometry(seatFront, WALL_H - (win.y + win.h / 2), 0.1),
    wallMat,
  );
  above.position.set(0, (WALL_H + win.y + win.h / 2) / 2, wallZ);
  above.castShadow = true;
  above.receiveShadow = true;
  scene.add(above);
  const frameMat = new THREE.MeshStandardMaterial({ color: "#f5f2ec", roughness: 0.6 });
  // the frame's origin is the window's centre (the bars are drawn where they are in the room)
  const frameParts = new THREE.Group();
  frameParts.position.set(-win.x, -win.y, -wallZ);
  const bars: readonly (readonly [number, number, number, number])[] = [
    [win.x, win.y + win.h / 2, win.w, 0.08],
    [win.x, win.y - win.h / 2, win.w, 0.08],
    [win.x - win.w / 2, win.y, 0.08, win.h],
    [win.x + win.w / 2, win.y, 0.08, win.h],
    [win.x, win.y + 0.1, win.w, 0.06],
    [win.x, win.y, 0.06, win.h],
  ];
  bars.forEach(([x, y, w, h]) => {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.1), frameMat);
    bar.position.set(x, y, wallZ);
    bar.castShadow = true;
    frameParts.add(bar);
  });
  const frame = assets.model("window-frame", frameParts).object;
  frame.position.set(win.x, win.y, wallZ);
  scene.add(frame);
  const skyMat = new THREE.MeshBasicMaterial({ color: "#9cc9f0" });
  const sky = new THREE.Mesh(new THREE.PlaneGeometry(12, 7), skyMat);
  sky.position.set(win.x, win.y, wallZ - 3);
  scene.add(sky);

  // the desk, with a drawer in its front
  // the desk's origin is the middle of its top (its parts are drawn where they are in the room)
  const deskParts = new THREE.Group();
  deskParts.position.set(0, -DESK.top, -deskCentreZ);
  const deskTex = wood("#b07a4f", "#6e4527");
  deskTex.repeat.set(2, 1);
  const deskWood = new THREE.MeshStandardMaterial({ map: deskTex, roughness: 0.7 });
  assets.texture("desk-wood", deskWood);
  const desk = new THREE.Mesh(new THREE.BoxGeometry(DESK.w + 0.2, 0.06, DESK.d + 0.2), deskWood);
  desk.position.set(0, DESK.top - 0.03, deskCentreZ);
  desk.receiveShadow = true;
  desk.castShadow = true;
  deskParts.add(desk);
  const apronMat = new THREE.MeshStandardMaterial({ color: "#8a5a36", roughness: 0.75 });
  // the apron, round the opening the drawer slides out of
  const hole = { x: -DESK.w / 2 + 0.7, w: 1.02, y0: DESK.top - 0.215, y1: DESK.top - 0.09 };
  const apronSpan = { x0: -(DESK.w + 0.2) / 2, x1: (DESK.w + 0.2) / 2, y0: DESK.top - 0.24 };
  const apronParts: readonly (readonly [number, number, number, number])[] = [
    [apronSpan.x0, hole.x - hole.w / 2, apronSpan.y0, DESK.top - 0.06],
    [hole.x + hole.w / 2, apronSpan.x1, apronSpan.y0, DESK.top - 0.06],
    [hole.x - hole.w / 2, hole.x + hole.w / 2, hole.y1, DESK.top - 0.06],
    [hole.x - hole.w / 2, hole.x + hole.w / 2, apronSpan.y0, hole.y0],
  ];
  apronParts.forEach(([x0, x1, y0, y1]) => {
    const apron = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, y1 - y0, 0.04), apronMat);
    apron.position.set((x0 + x1) / 2, (y0 + y1) / 2, deskFrontZ);
    apron.castShadow = true;
    deskParts.add(apron);
  });
  const drawerFront = new THREE.Mesh(
    new THREE.BoxGeometry(1.1, 0.13, 0.02),
    new THREE.MeshStandardMaterial({ color: "#9a6a42", roughness: 0.7 }),
  );
  drawerFront.position.set(-DESK.w / 2 + 0.7, DESK.top - 0.15, deskFrontZ + 0.025);
  scene.add(drawerFront);
  const knob = new THREE.Mesh(
    new THREE.CylinderGeometry(0.025, 0.025, 0.03, 16),
    new THREE.MeshStandardMaterial({ color: "#d9b46a", metalness: 0.7, roughness: 0.3 }),
  );
  knob.rotation.x = Math.PI / 2;
  knob.position.set(drawerFront.position.x, DESK.top - 0.15, deskFrontZ + 0.05);
  scene.add(knob);
  // the drawer slides out as one: its front, its knob and the box behind them, with the stickers
  // thrown off the album lying on its floor
  const drawer = new THREE.Group();
  scene.add(drawer);
  drawer.attach(drawerFront);
  drawer.attach(knob);
  const drawerBox = makeDrawerBox();
  drawerBox.group.position.set(hole.x, hole.y0 + 0.005, deskFrontZ);
  drawer.add(drawerBox.group);
  drawerFront.userData = { thing: "drawer-front" };
  knob.userData = { thing: "drawer-front" };
  drawerBox.group.userData = { thing: "drawer-inside" };
  const drawerState = { open: false, out: 0 };
  const legMat = new THREE.MeshStandardMaterial({ color: "#7a5234", roughness: 0.8 });
  [-1, 1].forEach((sx) =>
    [-1, 1].forEach((sz) => {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.07, DESK.top - 0.06, 0.07), legMat);
      leg.position.set(sx * (DESK.w / 2), (DESK.top - 0.06) / 2, deskCentreZ + sz * (DESK.d / 2));
      leg.castShadow = true;
      deskParts.add(leg);
    }),
  );
  const deskModel = assets.model("desk", deskParts).object;
  deskModel.position.set(0, DESK.top, deskCentreZ);
  scene.add(deskModel);
  // soft dark patches where things meet what they stand on (cheap, so on every device)
  const contactMap = contactTexture();
  const contact = (w: number, d: number, strength: number): THREE.Mesh => {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(w * 1.6, d * 1.6),
      new THREE.MeshBasicMaterial({
        color: "#000000",
        alphaMap: contactMap,
        transparent: true,
        opacity: strength,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    m.rotation.x = -Math.PI / 2;
    m.position.y = 0.002;
    m.renderOrder = -1;
    // not a thing to tap
    m.raycast = () => undefined;
    return m;
  };
  const underDesk = contact(DESK.w + 0.1, DESK.d + 0.1, 0.55);
  underDesk.position.set(0, 0.002, deskCentreZ);
  scene.add(underDesk);
  const deskOrigin = new THREE.Vector3(-DESK.w / 2, DESK.top, deskBackZ + 0.05);
  const deskRect = { left: deskOrigin.x, back: deskOrigin.z, w: DESK.w, d: DESK.d, top: DESK.top };
  const deskStickers = createDeskStickers(scene, deskRect);
  const cellCentre = (col: number, row: number, size: Footprint) =>
    new THREE.Vector3(
      deskOrigin.x + (col + size.cols / 2) * CELL,
      DESK.top,
      deskOrigin.z + (row + size.rows / 2) * CELL,
    );

  // the grid, shown while things are being moved
  const grid = new THREE.Group();
  const gridMat = new THREE.LineBasicMaterial({
    color: "#ffffff",
    transparent: true,
    opacity: 0.35,
  });
  const gridPoints = [
    ...Array.from({ length: COLS + 1 }, (_, c) => [
      new THREE.Vector3(deskOrigin.x + c * CELL, DESK.top + 0.002, deskOrigin.z),
      new THREE.Vector3(deskOrigin.x + c * CELL, DESK.top + 0.002, deskOrigin.z + DESK.d),
    ]),
    ...Array.from({ length: ROWS + 1 }, (_, r) => [
      new THREE.Vector3(deskOrigin.x, DESK.top + 0.002, deskOrigin.z + r * CELL),
      new THREE.Vector3(deskOrigin.x + DESK.w, DESK.top + 0.002, deskOrigin.z + r * CELL),
    ]),
  ].flat();
  grid.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(gridPoints), gridMat));
  grid.visible = false;
  scene.add(grid);

  // the book stand on the desk: the albums stand between two bookends
  const standParts = new THREE.Group();
  const endMat = new THREE.MeshStandardMaterial({
    color: "#3a3f44",
    metalness: 0.5,
    roughness: 0.4,
  });
  [-0.2, 0.2].forEach((x) => {
    const end = new THREE.Mesh(new THREE.BoxGeometry(0.015, 0.36, 0.2), endMat);
    end.position.set(x, 0.18, 0);
    end.castShadow = true;
    standParts.add(end);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.008, 0.2), endMat);
    foot.position.set(x + (x < 0 ? 0.06 : -0.06), 0.004, 0);
    standParts.add(foot);
  });
  const stand = assets.model("book-stand", standParts).object;

  // the albums: each either standing in the stand (a spine) or open on the desk
  type Album = { seed: number; spine: THREE.Mesh; open: THREE.Group | null };
  const albums: Album[] = Array.from({ length: 5 }, (_, i) => {
    const spine = new THREE.Mesh(
      new THREE.BoxGeometry(0.06, 0.34, 0.24),
      new THREE.MeshStandardMaterial({ color: COVERS[i % COVERS.length], roughness: 0.8 }),
    );
    spine.position.set(-0.15 + i * 0.075, 0.17, 0);
    spine.rotation.z = i === 4 ? -0.08 : 0;
    spine.castShadow = true;
    spine.userData = { album: i };
    stand.add(spine);
    return { seed: i, spine, open: null };
  });

  // things on the desk
  const items: Item[] = [];
  const occupied = (except: string | null) => items.filter((it) => it.id !== except);
  const fits = (col: number, row: number, size: Footprint, except: string | null) =>
    col >= 0 &&
    row >= 0 &&
    col + size.cols <= COLS &&
    row + size.rows <= ROWS &&
    occupied(except).every(
      (o) =>
        col + size.cols <= o.cell.col ||
        o.cell.col + o.size.cols <= col ||
        row + size.rows <= o.cell.row ||
        o.cell.row + o.size.rows <= row,
    );
  const place = (it: Item) =>
    it.object.position.copy(cellCentre(it.cell.col, it.cell.row, it.size));
  // an album taken out lies at the front first, near the hand
  const firstFree = (size: Footprint) =>
    Array.from({ length: ROWS * COLS }, (_, i) => ({
      col: [4, 5, 3, 6, 2, 7, 1, 8, 0][i % COLS] ?? i % COLS,
      row: ROWS - size.rows - Math.floor(i / COLS),
    })).find((c) => c.row >= 0 && fits(c.col, c.row, size, null));
  const addItem = (it: Item) => {
    items.push(it);
    it.object.userData = { item: it.id };
    it.object.add(contact(it.size.cols * CELL * 0.85, it.size.rows * CELL * 0.85, 0.45));
    place(it);
    scene.add(it.object);
  };

  const albumSize: Footprint = { cols: 4, rows: 3 };
  const takeOut = (a: Album) => {
    if (a.open) return;
    const cell = firstFree(albumSize);
    if (!cell) return;
    const group = makeAlbum(a.seed);
    a.open = group;
    a.spine.visible = false;
    addItem({ id: `album-${a.seed}`, object: group, size: albumSize, cell, kind: "album" });
    if (a.seed === REAL) paintReal();
    renderer.shadowMap.needsUpdate = true;
  };
  // the first album is the real one (the data holds one album so far): its pages are the album's
  const REAL = 0;
  const content: { now: RoomContent | null } = { now: null };
  const realAlbum = () => albums.find((a) => a.seed === REAL)?.open ?? null;
  const paintReal = () => {
    const open = realAlbum();
    if (open && content.now) paintAlbumPages(open, content.now.left, content.now.right);
  };
  const putBack = (id: string) => {
    const i = items.findIndex((it) => it.id === id);
    const it = items[i];
    if (!it || it.kind !== "album") return;
    const a = albums.find((x) => x.open === it.object);
    if (a) {
      a.open = null;
      a.spine.visible = true;
    }
    scene.remove(it.object);
    items.splice(i, 1);
    renderer.shadowMap.needsUpdate = true;
  };
  // the stand at the back left, the laptop at the back right (the plant is on the window seat)
  const plantDrawn = makePlant();
  plantDrawn.scale.setScalar(1.5);
  const plant = assets.model("plant", plantDrawn).object;
  plant.position.set(-seatBack / 2 + 0.3, seatTop, wallZ + 0.3);
  plant.add(contact(0.4, 0.4, 0.5));
  scene.add(plant);
  addItem({
    id: "stand",
    object: stand,
    size: { cols: 2, rows: 1 },
    cell: { col: 0, row: 0 },
    kind: "mug",
  });
  const laptop = makeLaptop();
  const laptopModel = assets.model("laptop", laptop.group);
  addItem({
    id: "laptop",
    object: laptopModel.object,
    size: { cols: 3, rows: 2 },
    cell: { col: 8, row: 0 },
    kind: "laptop",
  });
  const first = albums[0];
  if (first) takeOut(first);
  // while the room loads, only the album is seen, lying on a plain desk of the desk's colour
  // (lit as the room will be); the rest fades in round it once the files are in
  const cover = new THREE.Mesh(
    new THREE.PlaneGeometry(40, 40),
    new THREE.MeshStandardMaterial({ color: "#a2704a", roughness: 0.75 }),
  );
  cover.rotation.x = -Math.PI / 2;
  cover.position.set(0, DESK.top - 0.001, deskCentreZ);
  cover.receiveShadow = true;
  cover.layers.set(LOADING);
  scene.add(cover);
  realAlbum()?.traverse((o) => o.layers.enable(LOADING));
  camera.layers.set(LOADING);
  const loading = { done: false, asked: false };
  const lid = { open: true, angle: -1.85 };
  laptop.lid.rotation.x = lid.angle;

  // light: the sky (and what the sunlit room throws back up), the sun through the window, a
  // lamp at night; all set by the hour in applyLight
  const hemi = new THREE.HemisphereLight("#dfe8f5", "#6b4a33", 0.6);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight("#fff2d6", 2.5);
  sun.castShadow = true;
  sun.shadow.mapSize.set(options.light ? 512 : 2048, options.light ? 512 : 2048);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.02;
  scene.add(sun);
  scene.add(sun.target);
  sun.target.position.set(0, DESK.top, deskCentreZ);
  // what the sun's shadows are drawn over: the window seat, the desk and the floor in sight (the
  // shadow map's pixels spread over this and no more)
  const shadowed = new THREE.Box3(
    new THREE.Vector3(-2.4, 0, wallZ - 0.2),
    new THREE.Vector3(2.4, win.y + win.h / 2 + 0.15, roomWallZ + 6),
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
  // the desk lamp: a thing on the desk like the others (its light goes where it is put); a
  // bulb's falloff, its shadows drawn only while it is on
  const lampGroup = new THREE.Group();
  const lamp = new THREE.PointLight("#ffc98a", 0, 5, 2);
  lamp.position.set(0, 0.62, 0);
  lamp.castShadow = !options.light;
  lamp.shadow.mapSize.set(512, 512);
  lamp.shadow.bias = -0.002;
  lamp.shadow.radius = 3;
  // what is right at the bulb (a stem under it) casts no shadow
  lamp.shadow.camera.near = 0.1;
  lampGroup.add(lamp);
  // seen while the room loads too
  [hemi, sun, lamp].forEach((l) => l.layers.enable(LOADING));
  // soft reflections (the laptop's metal, the paper's sheen): a plain room's light, prefiltered
  // once; not on a weak device
  const pmrem = options.light ? null : new THREE.PMREMGenerator(renderer);
  const envMap = pmrem?.fromScene(new RoomEnvironment(), 0.04).texture ?? null;
  scene.environment = envMap;
  const lampMat = new THREE.MeshStandardMaterial({
    color: "#2f3a33",
    roughness: 0.5,
    metalness: 0.4,
  });
  const lampBase = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.1, 0.03, 20), lampMat);
  lampBase.position.y = 0.015;
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.6, 8), lampMat);
  stem.position.y = 0.3;
  const shadeMat = new THREE.MeshStandardMaterial({
    color: "#2f3a33",
    emissive: "#ffc98a",
    emissiveIntensity: 0,
    side: THREE.DoubleSide,
  });
  const shade = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.12, 20, 1, true), shadeMat);
  shade.position.y = 0.66;
  // only the shade casts: the stem and the base lie right under the bulb, where their shadows
  // would be a blot round the lamp (the soft patch under it does instead)
  [lampBase, stem, shade].forEach((m) => {
    m.castShadow = m === shade;
    lampGroup.add(m);
  });
  addItem({
    id: "lamp",
    object: assets.model("lamp", lampGroup, { node: "light", object: lamp }).object,
    size: { cols: 1, rows: 1 },
    cell: { col: 11, row: 0 },
    kind: "lamp",
  });
  // the clear pocket, beside the album: what was received and not stuck yet
  const pocket = makePocket();
  addItem({
    id: "pocket",
    object: pocket.group,
    size: { cols: 2, rows: 2 },
    cell: { col: 9, row: 3 },
    kind: "pocket",
  });

  // the weather outside: falling rain or snow, seen through the window
  const fallCount = options.light ? 300 : 900;
  const fallGeo = new THREE.BufferGeometry();
  const fallPos = new Float32Array(fallCount * 3);
  Array.from({ length: fallCount }, (_, i) => i).forEach((i) => {
    fallPos[i * 3] = win.x + (Math.random() - 0.5) * 6;
    fallPos[i * 3 + 1] = Math.random() * 4;
    fallPos[i * 3 + 2] = wallZ - 0.3 - Math.random() * 2;
  });
  fallGeo.setAttribute("position", new THREE.BufferAttribute(fallPos, 3));
  const fallMat = new THREE.PointsMaterial({
    color: "#cfe0f0",
    size: 0.025,
    transparent: true,
    opacity: 0.8,
  });
  const fall = new THREE.Points(fallGeo, fallMat);
  fall.visible = false;
  scene.add(fall);
  // rain falls in streaks: each drop a short line
  const streakPos = new Float32Array(fallCount * 6);
  const streakGeo = new THREE.BufferGeometry();
  streakGeo.setAttribute("position", new THREE.BufferAttribute(streakPos, 3));
  const streakMat = new THREE.LineBasicMaterial({
    color: "#9fb4c8",
    transparent: true,
    opacity: 0.55,
  });
  const streaks = new THREE.LineSegments(streakGeo, streakMat);
  streaks.visible = false;
  scene.add(streaks);

  const state = {
    hour: 10,
    month: 5,
    weather: "clear" as Weather,
    editing: false,
    frame: 0,
    frames: [] as number[],
    drawn: 0,
    shadowed: 0,
  };

  // the light at the hour, month and weather (core/daylight.ts: every quantity drifts, so dawn
  // and dusk pass through their colours rather than switching)
  const bounceDark = new THREE.Color("#3a2a20");
  const bounceLit = new THREE.Color("#b98458");
  const lampOn = { now: 0 };
  const applyLight = () => {
    const l = roomLightAt(state.hour * 60, state.month, state.weather);
    const rgb = (c: THREE.Color, [r, g, b]: readonly [number, number, number]) =>
      c.setRGB(r, g, b, THREE.SRGBColorSpace);
    // from outside the window: always from the window's side (behind the room's wall the sun is
    // in the wall's shadow anyway), never from under the horizon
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
    renderer.shadowMap.needsUpdate = true;
    fitShadow();
    // the sky's light (some of it is the environment's, where there is one); the sunlit desk and
    // floor throw a warm light back up
    hemi.intensity = l.ambient * (envMap ? 0.7 : 0.85);
    rgb(hemi.color, l.ambientColour);
    hemi.groundColor.copy(bounceDark).lerp(bounceLit, Math.min(1, l.sun * 0.8 + l.warm * 0.2));
    scene.environmentIntensity = 0.15 * l.ambient;
    lamp.intensity = 1.7 * l.lamp;
    lampOn.now = l.lamp;
    lamp.shadow.autoUpdate = l.lamp > 0.02;
    lamp.shadow.needsUpdate = true;
    shadeMat.emissiveIntensity = 2.2 * l.lamp;
    // the eye opens up in the dark
    renderer.toneMappingExposure = 1 + 0.4 * l.dim;
    // the sky in the window; seen through it, the outside is all sky
    rgb(skyMat.color, l.sky);
    scene.background = skyMat.color.clone();
    fall.visible = state.weather === "snow";
    streaks.visible = state.weather === "rain";
    fallMat.size = state.weather === "snow" ? 0.05 : 0.02;
    fallMat.color.set(state.weather === "snow" ? "#ffffff" : "#bcd0e4");
  };
  applyLight();

  // pointing: tap a spine to take an album out; tap the laptop to open or shut it; tap an open
  // album to put it back; while editing, drag things across the grid
  const ray = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const deskPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -DESK.top);
  const pick = (e: { readonly clientX: number; readonly clientY: number }) => {
    const r = renderer.domElement.getBoundingClientRect();
    pointer.set(
      ((e.clientX - r.left) / r.width) * 2 - 1,
      -((e.clientY - r.top) / r.height) * 2 + 1,
    );
    ray.setFromCamera(pointer, camera);
  };
  const owner = (o: THREE.Object3D | null): THREE.Object3D | null =>
    o === null
      ? null
      : o.userData.item ||
          o.userData.album !== undefined ||
          o.userData.thing ||
          o.userData.deskSticker
        ? o
        : owner(o.parent);
  const shown = (o: THREE.Object3D | null): boolean => o === null || (o.visible && shown(o.parent));
  // the thing under the pointer: the nearest solid thing seen there (nothing behind it)
  const hitThing = (): THREE.Object3D | null => {
    const near = ray
      .intersectObjects(scene.children, true)
      .find((h) => h.object instanceof THREE.Mesh && shown(h.object));
    return near ? owner(near.object) : null;
  };
  const drag = {
    id: null as string | null,
    from: { x: 0, y: 0 },
    moved: false,
    down: false,
    dragged: false,
    // a sticker on the desk being slid (its placement), and the grab's distance from its centre
    sticker: null as string | null,
    grab: { x: 0, z: 0 },
  };
  // seen close over the album (the 2D album lies over it then): the desk takes no touches
  const zoom = {
    close: false,
    saved: { pos: new THREE.Vector3(), target: new THREE.Vector3() },
  };

  // moving across: the point of the desk under the finger (or the mouse) stays under it, so
  // the view only slides along the desk; with two fingers down it is the controls' pinch
  const pointers = new Map<number, { x: number; y: number }>();
  const pan: { anchor: THREE.Vector3 | null } = { anchor: null };
  const deskAt = (x: number, y: number): THREE.Vector3 | null => {
    pick({ clientX: x, clientY: y });
    return ray.ray.intersectPlane(deskPlane, new THREE.Vector3());
  };
  const anchorPan = () => {
    const [only] = pointers.size === 1 ? [...pointers.values()] : [];
    pan.anchor =
      only && !drag.id && !drag.sticker && !zoom.close && loading.done
        ? deskAt(only.x, only.y)
        : null;
  };
  const onDown = (e: PointerEvent) => {
    if (zoom.close || !loading.done) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    pick(e);
    drag.from = { x: e.clientX, y: e.clientY };
    drag.moved = false;
    drag.down = true;
    drag.dragged = false;
    const hit = hitThing();
    drag.id =
      state.editing && hit && typeof hit.userData.item === "string" ? hit.userData.item : null;
    const stuck = hit?.userData.deskSticker;
    drag.sticker = !state.editing && typeof stuck === "string" ? stuck : null;
    if (drag.sticker) {
      const at = deskAt(e.clientX, e.clientY);
      const now = deskStickers.where(drag.sticker);
      drag.grab = at && now ? { x: now.x - at.x, z: now.z - at.z } : { x: 0, z: 0 };
    }
    controls.enabled = drag.id === null && drag.sticker === null;
    anchorPan();
  };
  const onMove = (e: PointerEvent) => {
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pan.anchor && pointers.size === 1 && !zoom.close) {
      const at = deskAt(e.clientX, e.clientY);
      if (at) {
        const by = pan.anchor.clone().sub(at).setY(0);
        camera.position.add(by);
        controls.target.add(by);
        keepOnDesk();
      }
    }
    if (drag.sticker) {
      if (Math.hypot(e.clientX - drag.from.x, e.clientY - drag.from.y) > 4) drag.moved = true;
      const at = drag.moved ? deskAt(e.clientX, e.clientY) : null;
      if (at) deskStickers.slide(drag.sticker, at.x + drag.grab.x, at.z + drag.grab.z);
      return;
    }
    if (!drag.id) return;
    if (Math.hypot(e.clientX - drag.from.x, e.clientY - drag.from.y) > 4) drag.moved = true;
    pick(e);
    const at = new THREE.Vector3();
    if (!ray.ray.intersectPlane(deskPlane, at)) return;
    const it = items.find((x) => x.id === drag.id);
    if (!it) return;
    const col = Math.round((at.x - deskOrigin.x) / CELL - it.size.cols / 2);
    const row = Math.round((at.z - deskOrigin.z) / CELL - it.size.rows / 2);
    if (fits(col, row, it.size, it.id)) {
      it.cell.col = col;
      it.cell.row = row;
      place(it);
    }
  };
  const onUp = (e: PointerEvent) => {
    pointers.delete(e.pointerId);
    anchorPan();
    // only a press that began on the desk (not on the controls or an overlay above it)
    if (!drag.down) return;
    drag.down = false;
    drag.dragged = (drag.id !== null || drag.sticker !== null) && drag.moved;
    // a sticker slid across the desk is let go where it lies: saved
    const slid = drag.sticker && drag.moved ? deskStickers.where(drag.sticker) : null;
    if (drag.sticker && slid)
      options.onDeskMoved?.(drag.sticker, fromDesk(deskRect, slid.x, slid.z));
    drag.id = null;
    drag.sticker = null;
    controls.enabled = !zoom.close;
  };
  // a tap (a click, so that what it opens is not hit by the click itself): a spine takes its
  // album out; the real album is come close to (any other is put back); the drawer's front pulls
  // it out or pushes it in, a tap into it opens it; the laptop opens or shuts. While things are
  // being moved, a tap on an album puts it back
  const onTap = (e: MouseEvent) => {
    if (zoom.close || drag.dragged || !loading.done) return;
    if (Math.hypot(e.clientX - drag.from.x, e.clientY - drag.from.y) > 6) return;
    pick(e);
    const hit = hitThing();
    const tapped = typeof hit?.userData.deskSticker === "string" ? hit.userData.deskSticker : null;
    if (!state.editing) options.onDeskSticker?.(tapped);
    if (!hit || tapped) return;
    const it = items.find((x) => x.id === hit.userData.item);
    if (state.editing) {
      if (it?.kind === "album") putBack(it.id);
      return;
    }
    if (typeof hit.userData.album === "number") {
      const a = albums[hit.userData.album];
      if (a) takeOut(a);
      return;
    }
    if (hit.userData.thing === "drawer-front") drawerState.open = !drawerState.open;
    if (hit.userData.thing === "drawer-inside") {
      if (drawerState.open) options.onDrawer?.();
      else drawerState.open = true;
    }
    if (it?.kind === "laptop") lid.open = !lid.open;
    if (it?.kind === "pocket") options.onPocket?.();
    if (it?.kind === "album") {
      if (it.object === realAlbum()) options.onAlbum?.();
      else putBack(it.id);
    }
  };
  const stop = new AbortController();
  renderer.domElement.addEventListener("pointerdown", onDown, { signal: stop.signal });
  renderer.domElement.addEventListener("click", onTap, { signal: stop.signal });
  addEventListener("pointermove", onMove, { signal: stop.signal });
  addEventListener("pointerup", onUp, { signal: stop.signal });
  addEventListener("pointercancel", onUp, { signal: stop.signal });
  // the lamp's glow at night (a bloom over what is brighter than white): not on a weak device;
  // made the first time the lamp is on
  const post: {
    now: {
      composer: EffectComposer;
      bloom: UnrealBloomPass;
      target: THREE.WebGLRenderTarget;
    } | null;
  } = { now: null };
  const postOf = () => {
    if (post.now) return post.now;
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    const target = new THREE.WebGLRenderTarget(size.x, size.y, {
      type: THREE.HalfFloatType,
      samples: 4,
    });
    const composer = new EffectComposer(renderer, target);
    composer.setPixelRatio(renderer.getPixelRatio());
    composer.setSize(host.clientWidth, host.clientHeight);
    composer.addPass(new RenderPass(scene, camera));
    const bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.5, 0.35, 1.6);
    composer.addPass(bloom);
    composer.addPass(new OutputPass());
    post.now = { composer, bloom, target };
    return post.now;
  };
  const draw = (glow = !options.light && lampOn.now > 0.02) => {
    if (!glow) {
      renderer.render(scene, camera);
      return;
    }
    const p = postOf();
    p.bloom.strength = 0.6 * Math.max(lampOn.now, 0.3);
    p.composer.render();
  };

  // the room shown: the last frame with only the album is laid over it, and fades away
  const reveal = () => {
    draw();
    const veil = document.createElement("canvas");
    veil.width = renderer.domElement.width;
    veil.height = renderer.domElement.height;
    veil.getContext("2d")?.drawImage(renderer.domElement, 0, 0);
    Object.assign(veil.style, {
      position: "absolute",
      inset: "0",
      width: "100%",
      height: "100%",
      pointerEvents: "none",
      transition: "opacity 700ms ease-out",
    });
    host.append(veil);
    camera.layers.set(0);
    renderer.shadowMap.needsUpdate = true;
    loading.done = true;
    controls.enabled = !zoom.close;
    const gone = () => veil.remove();
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) gone();
    else {
      requestAnimationFrame(() => {
        veil.style.opacity = "0";
      });
      veil.addEventListener("transitionend", gone, { once: true });
      setTimeout(gone, 1200);
    }
    options.onReady?.();
  };
  controls.enabled = false;
  void assets.ready(WAIT_MS).then(() => {
    if (!stop.signal.aborted) loading.asked = true;
  });

  const resized = { once: false };
  const onResize = () => {
    renderer.setSize(host.clientWidth, host.clientHeight);
    post.now?.composer.setSize(host.clientWidth, host.clientHeight);
    camera.aspect = host.clientWidth / host.clientHeight;
    // the whole desk fits across at the farthest (further back on a tall screen); closer is a
    // pinch or a turn of the wheel
    const far =
      home.distanceTo(new THREE.Vector3(0, DESK.top, deskCentreZ - 0.2)) *
      Math.max(1, 1.15 / camera.aspect);
    controls.maxDistance = far;
    const back = camera.position.clone().sub(controls.target);
    if (!zoom.close && (back.length() > far || !resized.once))
      camera.position.copy(controls.target).add(back.setLength(far));
    resized.once = true;
    camera.updateProjectionMatrix();
  };
  onResize();
  addEventListener("resize", onResize, { signal: stop.signal });

  const clock = new THREE.Clock();
  const tick = () => {
    const dt = clock.getDelta();
    state.frames = [...state.frames.filter((t) => performance.now() - t < 1000), performance.now()];
    // the lid eases toward open or shut; the screen lights when open
    const target = lid.open ? -1.85 : 0;
    const moving =
      Math.abs(target - lid.angle) > 1e-3 ||
      Math.abs((drawerState.open ? DRAWER_PULL : 0) - drawerState.out) > 1e-4;
    lid.angle += (target - lid.angle) * Math.min(1, dt * 6);
    const lidNode = laptopModel.node("lid") ?? laptop.lid;
    lidNode.rotation.x = lid.angle;
    const screen = laptopModel.node("screen");
    const screenMat = screen instanceof THREE.Mesh ? screen.material : null;
    if (screenMat instanceof THREE.MeshStandardMaterial) {
      screenMat.emissiveIntensity = lid.open ? 0.35 : 0;
    }
    if (fall.visible || streaks.visible) {
      const speed = state.weather === "snow" ? 0.3 : 3;
      Array.from({ length: fallCount }, (_, i) => i).forEach((i) => {
        const y = (fallPos[i * 3 + 1] ?? 0) - speed * dt;
        fallPos[i * 3 + 1] = y < 0 ? 4 : y;
        if (state.weather === "snow")
          fallPos[i * 3] = (fallPos[i * 3] ?? 0) + Math.sin(y * 3 + i) * 0.002;
      });
      fallGeo.getAttribute("position").needsUpdate = true;
      if (streaks.visible) {
        Array.from({ length: fallCount }, (_, i) => i).forEach((i) => {
          const x = fallPos[i * 3] ?? 0;
          const y = fallPos[i * 3 + 1] ?? 0;
          const z = fallPos[i * 3 + 2] ?? 0;
          streakPos.set([x, y, z, x + 0.01, y + 0.12, z], i * 6);
        });
        streakGeo.getAttribute("position").needsUpdate = true;
      }
    }
    // the drawer slides toward out or in
    drawerState.out +=
      ((drawerState.open ? DRAWER_PULL : 0) - drawerState.out) * Math.min(1, dt * 7);
    drawer.position.z = drawerState.out;
    if (fly.active) {
      const k = Math.min(1, (performance.now() - fly.start) / FLY_MS);
      const ease = k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2;
      camera.position.lerpVectors(fly.from.pos, fly.to.pos, ease);
      camera.lookAt(fly.look.lerpVectors(fly.from.target, fly.to.target, ease));
      if (k >= 1) {
        fly.active = false;
        fly.arrived();
      }
    } else if (!zoom.close) controls.update();
    if (loading.asked && !loading.done) reveal();
    const now = performance.now();
    // stickers settling or in flight: drawn every frame while they move
    const flying = deskStickers.tick(now);
    // the shadows again: when something moves (the lid, the drawer, a thing dragged, the hour),
    // and twice a second whatever happens (a file that has come in)
    if (moving || drag.id || now - state.shadowed > 500) {
      renderer.shadowMap.needsUpdate = true;
      state.shadowed = now;
    }
    // close over the album the 2D album is worked on and the desk round it stands still: drawn
    // once a second only, to leave the frames to the album
    if (!zoom.close || fly.active || flying || now - state.drawn > 1000) {
      draw();
      state.drawn = now;
    }
    state.frame = requestAnimationFrame(tick);
  };

  // the camera's flight down to the album and back up
  const FLY_MS = 700;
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
  };
  const toScreen = (p: THREE.Vector3) => {
    const r = renderer.domElement.getBoundingClientRect();
    const v = p.clone().project(camera);
    return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
  };
  const worldOf = (o: THREE.Object3D, local: THREE.Vector3) => o.localToWorld(local.clone());
  const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  // a point over the desk above the top of the screen: what arrives comes from there
  const aboveScreen = () => {
    const r = renderer.domElement.getBoundingClientRect();
    const at = deskAt(r.left + r.width * 0.55, r.top - r.height * 0.1);
    return (at ?? new THREE.Vector3(0, DESK.top, deskBackZ)).setY(DESK.top + 1.4);
  };
  // thrown into the drawer: down into it when it is open, else a hop to its front. What flew in
  // on its own (a desk sticker thrown away) is not flown again when it lands in the drawer
  const skipDrawer = new Set<string>();
  const intoDrawer = () => ({
    to: drawerState.open
      ? new THREE.Vector3(hole.x, hole.y0 + 0.06, deskFrontZ + DRAWER_PULL - 0.3)
      : new THREE.Vector3(hole.x, DESK.top - 0.12, deskFrontZ + 0.06),
    ms: 520,
    arc: 0.3,
  });
  state.frame = requestAnimationFrame(tick);

  return {
    setTime: (hour, month) => {
      state.hour = hour;
      state.month = month;
      applyLight();
    },
    setWeather: (w) => {
      state.weather = w;
      applyLight();
    },
    setEditing: (on) => {
      state.editing = on;
      grid.visible = on;
    },
    setContent: (c) => {
      content.now = c;
      paintReal();
      drawerBox.fill(c.drawer);
      pocket.fill(c.pocket);
      deskStickers.set(c.desk);
    },
    zoomIn: (box, arrived) => {
      const open = realAlbum();
      if (!open) return false;
      if (!zoom.close) {
        zoom.saved.pos.copy(camera.position);
        zoom.saved.target.copy(controls.target);
      }
      zoom.close = true;
      controls.enabled = false;
      // looking straight down (a hair from the front, so the far edge is the top), from as high
      // as makes the page as tall on the screen as the box, shifted so it lies where the box is
      const r = renderer.domElement.getBoundingClientRect();
      const perPx = ALBUM_PAGE.d / box.height;
      const fov = THREE.MathUtils.degToRad(camera.fov);
      const height = (r.height * perPx) / (2 * Math.tan(fov / 2));
      const centre = open.position.clone().setY(open.position.y + ALBUM_PAGE.top);
      const target = centre
        .clone()
        .add(
          new THREE.Vector3(
            (r.left + r.width / 2 - (box.left + box.width / 2)) * perPx,
            0,
            (r.top + r.height / 2 - (box.top + box.height / 2)) * perPx,
          ),
        );
      flyTo(target.clone().add(new THREE.Vector3(0, height, height * 0.001)), target, arrived);
      return true;
    },
    zoomOut: (arrived) => {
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
    where: (thing) => {
      if (!loading.done) return null;
      if (thing.startsWith("desk-sticker:")) {
        const p = deskStickers.where(thing.slice("desk-sticker:".length));
        return p ? toScreen(p) : null;
      }
      const open = realAlbum();
      const spine = albums.find((a) => a.seed === REAL)?.spine;
      const at =
        thing === "album"
          ? open && worldOf(open, new THREE.Vector3(ALBUM_PAGE.w / 2, ALBUM_PAGE.top, 0))
          : thing === "spine"
            ? spine?.visible
              ? worldOf(spine, new THREE.Vector3(0, 0.1, 0))
              : null
            : thing === "drawer"
              ? worldOf(drawerFront, new THREE.Vector3(0.3, 0, 0.011))
              : thing === "drawer-inside"
                ? drawerState.out > DRAWER_PULL * 0.9
                  ? worldOf(drawerBox.group, new THREE.Vector3(0, 0.02, -0.12))
                  : null
                : worldOf(pocket.group, new THREE.Vector3(0, 0.016, 0));
      return at ? toScreen(at) : null;
    },
    drawerOpen: () => drawerState.out > DRAWER_PULL * 0.9,
    deskStickers: () => deskStickers.ids(),
    flights: () => deskStickers.flying(),
    setSelected: (id) => deskStickers.setSelected(id),
    landed: (effect, stickerId, sticker) => {
      // out of sight (close over the album), or not drawn yet: nothing to see
      if (!loading.done || zoom.close || reduced()) return;
      if (effect === "pressed" || effect === "lifted") deskStickers.settleSticker(stickerId);
      if (!sticker) return;
      if (effect === "pocket") {
        // from above the top of the screen, in an arc, into the pocket
        deskStickers.fly({
          sticker,
          from: aboveScreen(),
          to: worldOf(pocket.group, new THREE.Vector3(0, 0.05, -0.1)),
          ms: 700,
          arc: 0.35,
          size: [0.34, 0.17],
          spin: 0.9,
        });
      }
      if (effect === "drawer" && !skipDrawer.delete(stickerId)) {
        const from =
          realAlbum()
            ?.position.clone()
            .setY(DESK.top + 0.05) ?? aboveScreen();
        deskStickers.fly({ sticker, from, ...intoDrawer(), size: [0.17, 0.06], spin: 0.5 });
      }
    },
    discard: (placementId, done) => {
      const taken = deskStickers.take(placementId);
      if (!taken || reduced()) {
        done();
        return;
      }
      skipDrawer.add(taken.stickerId);
      deskStickers.fly({
        sticker: taken.sticker,
        from: taken.from,
        ...intoDrawer(),
        size: [taken.size, 0.05],
        spin: 0.4,
        done,
      });
    },
    deskPoint: (x, y) => {
      if (!loading.done) return null;
      const at = deskAt(x, y);
      if (!at) return null;
      const u = (at.x - deskRect.left) / deskRect.w;
      const v = (at.z - deskRect.back) / deskRect.d;
      return u >= 0 && u <= 1 && v >= 0 && v <= 1 ? { u, v } : null;
    },
    camera: () => ({
      position: camera.position.toArray(),
      target: controls.target.toArray(),
    }),
    fps: () => state.frames.length,
    bench: () => {
      const gl = renderer.getContext();
      // waits for the GPU to finish what it was given
      const finish = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
      const time = (glow: boolean) => {
        draw(glow);
        finish();
        const t0 = performance.now();
        Array.from({ length: 20 }).forEach(() => {
          // as when something moves: the shadows drawn again too
          renderer.shadowMap.needsUpdate = true;
          draw(glow);
        });
        finish();
        return Math.round(((performance.now() - t0) / 20) * 100) / 100;
      };
      const was = { shadows: renderer.shadowMap.enabled, env: scene.environment };
      const contacts: THREE.Object3D[] = [];
      scene.traverse((o) => {
        if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshBasicMaterial)
          if (o.material.alphaMap === contactMap) contacts.push(o);
      });
      const set = (shadows: boolean, env: boolean, contact: boolean) => {
        renderer.shadowMap.enabled = shadows;
        scene.environment = env ? was.env : null;
        contacts.forEach((o) => {
          o.visible = contact;
        });
      };
      set(false, false, false);
      const plain = time(false);
      set(false, false, true);
      const contact = time(false);
      set(was.shadows, false, true);
      const shadows = time(false);
      set(was.shadows, true, true);
      const environment = time(false);
      const bloom = options.light ? environment : time(true);
      set(was.shadows, true, true);
      return { plain, contact, shadows, environment, bloom };
    },
    dispose: () => {
      cancelAnimationFrame(state.frame);
      stop.abort();
      deskStickers.dispose();
      assets.dispose();
      controls.dispose();
      post.now?.composer.dispose();
      post.now?.target.dispose();
      envMap?.dispose();
      pmrem?.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
