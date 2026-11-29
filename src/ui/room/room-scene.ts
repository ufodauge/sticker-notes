import * as THREE from "three";
import type { Weather } from "../../core/daylight.ts";
import type { Landing } from "../../core/events.ts";
import type { Sticker } from "../../core/payload.ts";
import { overAlbum, type ScreenBox } from "./camera-rig.ts";
import { DESK, DESK_RECT, deskUV, ROOM } from "./layout.ts";
import { createCameraRig } from "./parts/camera.ts";
import { createContacts } from "./parts/contact.ts";
import { createDesk } from "./parts/desk.ts";
import { createFurniture } from "./parts/furniture.ts";
import { createInput, type InputHooks } from "./parts/input.ts";
import { createLights } from "./parts/light.ts";
import { createLoop } from "./parts/loop.ts";
import { createPost } from "./parts/post.ts";
import { createReveal } from "./parts/reveal.ts";
import { createShell } from "./parts/shell.ts";
import { createWeather } from "./parts/weather.ts";
import { roomAssets } from "./room-assets.ts";
import { createDeskStickers } from "./room-stickers.ts";
import { ALBUM_PAGE, paintAlbumPages, type RoomContent } from "./room-things.ts";

// The 3D desk, the app's desk at `/` (desk-choice.ts falls back to the flat one where it cannot
// be drawn well; `?room` asks for it outright): the desk seen from above at a slant, in three
// dimensions. On it, on a grid, things that can be moved about: the open album, a laptop whose lid
// opens and shuts, the pocket; a book stand with a spine for each album (another tapped, it is laid
// open in place of the one there); at the back a window with a plant, the sun coming in by the
// hour and the time of year, and the weather outside. The things are files a designer made
// (room-assets.ts, docs/room-assets.md), plain boxes standing in where there are none.
//
// The parts (parts/): the room's shell, the desk and its drawer, the things on the desk, the
// light, the weather, the camera, pointing, the drawing (with the lamp's glow) and the loop. The
// room is drawn only when something changed or moves (the loop's `invalidate`): still, it draws
// nothing at all.

export type { ScreenBox };

export type RoomOptions = InputHooks & {
  // lighter drawing for a weak device: no shadows, fewer pixels
  readonly light: boolean;
  // the room shown whole: the files the manifest lists have loaded (or failed, or were waited
  // for long enough). Until then only the album is seen, on a plain desk
  readonly onReady?: () => void;
};

// what a test (or anyone) can point at on the screen
type RoomThing =
  | "album"
  // an album's spine in the stand (by its place), the blank one after them
  | `spine:${number}`
  | "spine:new"
  | "drawer"
  | "drawer-inside"
  | "pocket"
  | `desk-sticker:${string}`;

export type Room = {
  readonly setTime: (hour: number, month: number) => void;
  readonly setWeather: (w: Weather) => void;
  readonly setEditing: (on: boolean) => void;
  readonly setContent: (c: RoomContent) => void;
  // the camera comes down over the open album until its spread fills `box`; false when it is
  // not lying on the desk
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
  // a sticker has landed (the `sticker.landed` event): into the pocket from above, into the
  // drawer, or pressed down on the desk; each a short flight or settling (none with reduced motion)
  readonly landed: (how: Landing, stickerId: string, sticker: Sticker | undefined) => void;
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
  // frames drawn so far (debug: still, the desk draws none)
  readonly frames: () => number;
  // milliseconds a frame takes to draw with the effects so far turned on one by one (debug: the
  // cost of each)
  readonly bench: () => Readonly<Record<string, number>>;
  readonly dispose: () => void;
};

// the files are waited for this long at most before the room is shown anyway
const WAIT_MS = 5000;
// drawn every frame at first, whatever happens: the reveal, and the measure of a weak device
// (Room3D.tsx reads `fps` after 3 seconds)
const WARM_MS = 4000;
// the shadows are drawn again at least this often while the room is drawn (a file come in)
const SHADOWS_MS = 500;

export function createRoom(host: HTMLElement, options: RoomOptions): Room {
  const renderer = new THREE.WebGLRenderer({ antialias: !options.light });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, options.light ? 1 : 2));
  renderer.setSize(host.clientWidth, host.clientHeight);
  renderer.shadowMap.enabled = !options.light;
  // shadows are drawn again only when something moved, not every frame
  renderer.shadowMap.autoUpdate = false;
  // filtered shadows, their edge softness set per light (shadow.radius)
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  host.append(renderer.domElement);
  const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

  // the first frame is asked for once this function has returned and everything below is made
  const loop = createLoop({
    step: (dt, now) => step(dt, now),
    draw: () => draw(),
    // close over the album the 2D album is worked on and the desk round it stands still: a
    // change alone is drawn once a second at most, to leave the frames to the album
    hold: () => (rig.close() && !rig.flying() ? 1000 : 0),
    warmMs: WARM_MS,
  });
  // something changed: to be drawn (`shadows`: something that casts them moved)
  const changed = (shadows = false) => {
    if (shadows) renderer.shadowMap.needsUpdate = true;
    loop.invalidate();
  };
  // models and textures from files, where a designer has made them
  const assets = roomAssets(renderer.domElement, () => changed(true));
  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#2b2420");
  const rig = createCameraRig(renderer.domElement, host.clientWidth, host.clientHeight, () =>
    changed(),
  );
  const { camera, controls } = rig;
  const contacts = createContacts();
  const shell = createShell(scene, assets, contacts);
  const desk = createDesk(scene, assets, contacts);
  const deskStickers = createDeskStickers(scene, DESK_RECT);
  const lights = createLights(scene, renderer, { light: options.light, sky: shell.sky });
  const content: { now: RoomContent | null } = { now: null };
  // the open album's pages (not while the book flying back is still the other album)
  const paintOpen = () => {
    const now = content.now;
    if (now && furniture.shelf.shown() === now.open)
      paintAlbumPages(furniture.book, now.left, now.right);
  };
  const furniture = createFurniture(scene, assets, contacts, {
    bulb: lights.bulb,
    paint: paintOpen,
    reduced,
    moved: () => changed(true),
  });
  const { book, shelf, pocket } = furniture;
  const weather = createWeather(scene, options.light);
  // the book lying open on the desk (not on its way to or from the stand)
  const lying = () => !shelf.busy();
  const reveal = createReveal({
    scene,
    camera,
    host,
    canvas: renderer.domElement,
    seen: [book, ...lights.all],
    reduced,
  });
  const state = { hour: 10, month: 5, weather: "clear" as Weather, editing: false, asked: false };
  const input = createInput({
    dom: renderer.domElement,
    scene,
    rig,
    desk,
    furniture,
    deskStickers,
    hooks: options,
    editing: () => state.editing,
    shown: reveal.shown,
    lying,
    changed,
  });
  const post = createPost(renderer, scene, camera, () => ({
    w: host.clientWidth,
    h: host.clientHeight,
  }));
  const glow = () => (!options.light && lights.lampOn() > 0.02 ? lights.lampOn() : 0);
  const draw = () => post.draw(glow());
  const shadowed = { at: 0 };
  // a frame's steps: true while something moves
  const step = (dt: number, now: number): boolean => {
    // every part steps (none skipped because another moves)
    const moving = [furniture.update(dt, now), desk.update(dt)].some(Boolean);
    const falling = weather.update(dt);
    const flying = rig.update();
    if (state.asked && !reveal.shown()) {
      reveal.show(draw);
      renderer.shadowMap.needsUpdate = true;
      controls.enabled = !rig.close();
      options.onReady?.();
    }
    // stickers settling or in flight
    const stickers = deskStickers.tick(now);
    // the shadows again: when something moves (the lid, the drawer, an album), and every so often
    // while drawn
    if (moving || now - shadowed.at > SHADOWS_MS) {
      renderer.shadowMap.needsUpdate = true;
      shadowed.at = now;
    }
    return moving || falling || flying || stickers;
  };

  const applyLight = () => {
    lights.set(state.hour, state.month, state.weather);
    weather.set(state.weather);
    changed(true);
  };
  applyLight();
  controls.enabled = false;
  void assets.ready(WAIT_MS).then(() => {
    state.asked = true;
    changed();
  });
  const onResize = () => {
    renderer.setSize(host.clientWidth, host.clientHeight);
    post.resize(host.clientWidth, host.clientHeight);
    rig.resize(host.clientWidth, host.clientHeight);
  };
  onResize();
  const stop = new AbortController();
  addEventListener("resize", onResize, { signal: stop.signal });

  const toScreen = (p: THREE.Vector3) => {
    const r = renderer.domElement.getBoundingClientRect();
    const v = p.clone().project(camera);
    return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
  };
  const worldOf = (o: THREE.Object3D, local: THREE.Vector3) => o.localToWorld(local.clone());
  // a point over the desk above the top of the screen: what arrives comes from there
  const aboveScreen = () => {
    const r = renderer.domElement.getBoundingClientRect();
    const at = input.deskAt(r.left + r.width * 0.55, r.top - r.height * 0.1);
    return (at ?? new THREE.Vector3(0, DESK.top, ROOM.deskBackZ)).setY(DESK.top + 1.4);
  };
  // thrown into the drawer. What flew in on its own (a desk sticker thrown away) is not flown
  // again when it lands in the drawer
  const skipDrawer = new Set<string>();
  const intoDrawer = () => ({ to: desk.drawer.into(), ms: 520, arc: 0.3 });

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
      desk.setGrid(on);
      changed();
    },
    setContent: (c) => {
      content.now = c;
      shelf.set(c.albums, c.open);
      paintOpen();
      desk.drawer.box.fill(c.drawer);
      pocket.fill(c.pocket);
      deskStickers.set(c.desk);
      changed(true);
    },
    zoomIn: (box, arrived) => {
      if (!lying() && !rig.close()) return false;
      // straight down over the page, as big as the box and where it is (camera-rig.ts)
      const over = overAlbum({
        centre: book.position.clone().setY(book.position.y + ALBUM_PAGE.top),
        pageDepth: ALBUM_PAGE.d,
        view: renderer.domElement.getBoundingClientRect(),
        box,
        fov: camera.fov,
      });
      rig.comeDown(over.position, over.target, arrived);
      return true;
    },
    zoomOut: (arrived) => rig.goBack(arrived),
    where: (thing) => {
      if (!reveal.shown()) return null;
      if (thing.startsWith("desk-sticker:")) {
        const p = deskStickers.where(thing.slice("desk-sticker:".length));
        return p ? toScreen(p) : null;
      }
      const spine = thing.startsWith("spine:")
        ? shelf.spine(thing === "spine:new" ? "new" : Number(thing.slice("spine:".length)))
        : null;
      const at =
        thing === "album"
          ? lying()
            ? worldOf(book, new THREE.Vector3(ALBUM_PAGE.w / 2, ALBUM_PAGE.top, 0))
            : null
          : thing.startsWith("spine:")
            ? spine && worldOf(spine, new THREE.Vector3(0, 0.1, 0))
            : thing === "drawer"
              ? worldOf(desk.drawer.front, new THREE.Vector3(0.3, 0, 0.011))
              : thing === "drawer-inside"
                ? desk.drawer.out()
                  ? worldOf(desk.drawer.box.group, new THREE.Vector3(0, 0.02, -0.12))
                  : null
                : worldOf(pocket.group, new THREE.Vector3(0, 0.016, 0));
      return at ? toScreen(at) : null;
    },
    drawerOpen: desk.drawer.out,
    deskStickers: () => deskStickers.ids(),
    flights: () => deskStickers.flying(),
    setSelected: (id) => {
      deskStickers.setSelected(id);
      changed();
    },
    landed: (how, stickerId, sticker) => {
      // out of sight (close over the album), or not drawn yet: nothing to see
      if (!reveal.shown() || rig.close() || reduced()) return;
      if (how === "pressed" || how === "lifted") deskStickers.settleSticker(stickerId);
      changed();
      if (!sticker) return;
      if (how === "pocket") {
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
      if (how === "drawer" && !skipDrawer.delete(stickerId)) {
        const from = book.position.clone().setY(DESK.top + 0.05);
        deskStickers.fly({ sticker, from, ...intoDrawer(), size: [0.17, 0.06], spin: 0.5 });
      }
    },
    discard: (placementId, done) => {
      const taken = deskStickers.take(placementId);
      changed();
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
      if (!reveal.shown()) return null;
      const at = input.deskAt(x, y);
      return at ? deskUV(at.x, at.z) : null;
    },
    camera: () => ({
      position: camera.position.toArray(),
      target: controls.target.toArray(),
    }),
    fps: loop.fps,
    frames: loop.frames,
    bench: () => {
      const gl = renderer.getContext();
      // waits for the GPU to finish what it was given
      const finish = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
      const time = (bloom: boolean) => {
        const strength = bloom ? Math.max(lights.lampOn(), 1e-3) : 0;
        post.draw(strength);
        finish();
        const t0 = performance.now();
        Array.from({ length: 20 }).forEach(() => {
          // as when something moves: the shadows drawn again too
          renderer.shadowMap.needsUpdate = true;
          post.draw(strength);
        });
        finish();
        return Math.round(((performance.now() - t0) / 20) * 100) / 100;
      };
      const was = { shadows: renderer.shadowMap.enabled, env: scene.environment };
      const patches = contacts.within(scene);
      const set = (shadows: boolean, env: boolean, contact: boolean) => {
        renderer.shadowMap.enabled = shadows;
        scene.environment = env ? was.env : null;
        patches.forEach((o) => {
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
      changed(true);
      return { plain, contact, shadows, environment, bloom };
    },
    dispose: () => {
      loop.dispose();
      stop.abort();
      input.dispose();
      deskStickers.dispose();
      assets.dispose();
      rig.dispose();
      post.dispose();
      lights.dispose();
      contacts.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
