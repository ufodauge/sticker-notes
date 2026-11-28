import * as THREE from "three";
import type { Sticker } from "../../core/payload.ts";
import { stickerCanvas } from "../album/page-paint.ts";

// The stickers stuck on the bare desk (placements on the desk surface, core/surface.ts) drawn on
// the 3D desk's top, and the little flights of stickers arriving (into the pocket) and leaving
// (into the drawer). Plain three.js: the room (room-scene.ts) owns one of these.
//
// Where a sticker lies. The flat desk is a surface of 9 x 7 pages and a sticker's x and y are
// fractions of it (0..1 from its top left corner). The 3D desk's top is wider than tall (2 : 1), so
// the surface is stretched over it: x runs over the top's whole width (left to right), y over its
// whole depth (back to front). The middle of the flat desk is the middle of the 3D one. A sticker's
// size is not its share of the surface (it would be a speck on the 3D desk): its side is a fixed
// part of a desk unit per step of its scale (1..4), a little over twice what it is on the album's
// page, so that the pictures can be made out from the desk's whole view. Only where they lie is
// stretched.

// the desk's top: its left edge, its back edge, its width and depth, and its height
export type DeskRect = {
  readonly left: number;
  readonly back: number;
  readonly w: number;
  readonly d: number;
  readonly top: number;
};

export const toDesk = (r: DeskRect, u: number, v: number): { x: number; z: number } => ({
  x: r.left + u * r.w,
  z: r.back + v * r.d,
});

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

export const fromDesk = (r: DeskRect, x: number, z: number): { u: number; v: number } => ({
  u: clamp01((x - r.left) / r.w),
  v: clamp01((z - r.back) / r.d),
});

// a sticker's side on the desk per step of its scale (desk units; an album page is 0.48 wide)
const SIDE_PER_SCALE = 0.11;

// a sticker's side on the desk, from its scale
export const deskSize = (scale: number): number => SIDE_PER_SCALE * scale;

export type DeskSticker = {
  // the placement's ID
  readonly id: string;
  readonly stickerId: string;
  readonly sticker: Sticker;
  readonly x: number;
  readonly y: number;
  readonly scale: number;
  readonly rotation: number;
  readonly z: number;
};

// a sticker's height over the desk's top: above the wood, and each over the one stuck before it
const LIFT = 0.004;
const STEP = 0.0004;
// how far a selected one is lifted, and how long a placed one takes to settle
const RAISED = 0.03;
const SETTLE_MS = 280;

type Flight = {
  readonly mesh: THREE.Mesh;
  readonly from: THREE.Vector3;
  readonly to: THREE.Vector3;
  readonly start: number;
  readonly ms: number;
  readonly arc: number;
  readonly size: readonly [number, number];
  readonly spin: number;
  readonly done: () => void;
};

type Entry = {
  readonly group: THREE.Group;
  readonly art: THREE.Mesh;
  readonly shadow: THREE.Mesh;
  readonly sticker: Sticker;
  readonly stickerId: string;
  readonly state: {
    selected: boolean;
    settled: number | null;
    // its side, and its height over the desk
    size: number;
    y: number;
  };
};

export type DeskStickers = {
  // the stickers on the desk now (the ones taken off for a flight stay out)
  readonly set: (list: readonly DeskSticker[]) => void;
  readonly ids: () => readonly string[];
  // how many are in flight
  readonly flying: () => number;
  readonly where: (id: string) => THREE.Vector3 | null;
  // slid to a place on the desk (world x, z), clamped to the top; where it is as fractions
  readonly slide: (id: string, x: number, z: number) => { u: number; v: number } | null;
  readonly setSelected: (id: string | null) => void;
  // pressed down by a hand: lifted a little, then settling
  readonly settleSticker: (stickerId: string) => void;
  // lifts a sticker off the desk, for a flight: its place and look
  readonly take: (
    id: string,
  ) => { sticker: Sticker; stickerId: string; from: THREE.Vector3; size: number } | null;
  readonly fly: (f: {
    readonly sticker: Sticker;
    readonly from: THREE.Vector3;
    readonly to: THREE.Vector3;
    readonly ms: number;
    readonly arc: number;
    // the side at the start and at the end
    readonly size: readonly [number, number];
    readonly spin: number;
    readonly done?: () => void;
  }) => void;
  // moves what moves; whether anything still does
  readonly tick: (now: number) => boolean;
  readonly dispose: () => void;
};

const softTexture = (): THREE.CanvasTexture => {
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 64;
  const g = c.getContext("2d");
  if (g) {
    const grad = g.createRadialGradient(32, 32, 4, 32, 32, 32);
    grad.addColorStop(0, "#ffffff");
    grad.addColorStop(1, "#000000");
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
  }
  return new THREE.CanvasTexture(c);
};

export function createDeskStickers(scene: THREE.Scene, rect: DeskRect): DeskStickers {
  const layer = new THREE.Group();
  scene.add(layer);
  const geometry = new THREE.PlaneGeometry(1, 1);
  const soft = softTexture();
  const textures = new Map<Sticker, THREE.CanvasTexture>();
  const textureOf = (s: Sticker) => {
    const known = textures.get(s);
    if (known) return known;
    const t = new THREE.CanvasTexture(stickerCanvas(s));
    t.colorSpace = THREE.SRGBColorSpace;
    t.magFilter = THREE.NearestFilter;
    t.anisotropy = 4;
    textures.set(s, t);
    return t;
  };
  const entries = new Map<string, Entry>();
  // taken off the desk for a flight, not drawn there again until the store drops them
  const held = new Set<string>();
  const flights: Flight[] = [];
  const materials: THREE.Material[] = [];

  const art = (s: Sticker) => {
    const m = new THREE.MeshStandardMaterial({
      map: textureOf(s),
      alphaTest: 0.5,
      roughness: 0.7,
      side: THREE.DoubleSide,
    });
    materials.push(m);
    const mesh = new THREE.Mesh(geometry, m);
    mesh.rotation.x = -Math.PI / 2;
    return mesh;
  };
  const shadowOf = () => {
    const m = new THREE.MeshBasicMaterial({
      color: "#000000",
      alphaMap: soft,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    materials.push(m);
    const mesh = new THREE.Mesh(geometry, m);
    mesh.rotation.x = -Math.PI / 2;
    mesh.renderOrder = -1;
    // a soft patch is not something to tap
    mesh.raycast = () => undefined;
    return mesh;
  };

  const drop = (id: string) => {
    const e = entries.get(id);
    if (!e) return;
    layer.remove(e.group);
    [e.art.material, e.shadow.material].forEach((m) => {
      if (m instanceof THREE.Material) {
        m.dispose();
        materials.splice(materials.indexOf(m), 1);
      }
    });
    entries.delete(id);
  };

  const apply = (e: Entry, now: number): boolean => {
    // 0..1: how far it is lifted (selected, or just put down)
    const settling =
      e.state.settled === null ? 0 : Math.max(0, 1 - (now - e.state.settled) / SETTLE_MS);
    if (e.state.settled !== null && settling === 0) e.state.settled = null;
    const k = Math.max(e.state.selected ? 1 : 0, settling * settling);
    e.art.position.y = k * RAISED;
    e.art.scale.setScalar(e.state.size * (1 + 0.08 * k));
    e.shadow.scale.setScalar(e.state.size * (1.35 + 0.35 * k));
    e.shadow.position.set(0.01 * (1 + k), 0.0015 - LIFT, 0.012 * (1 + k));
    (e.shadow.material as THREE.MeshBasicMaterial).opacity = 0.32 - 0.12 * k;
    return settling > 0;
  };

  return {
    set: (list) => {
      const ids = new Set(list.map((s) => s.id));
      [...entries.keys()].filter((id) => !ids.has(id)).forEach(drop);
      [...held].filter((id) => !ids.has(id)).forEach((id) => held.delete(id));
      list
        .toSorted((a, b) => a.z - b.z)
        .forEach((s, rank) => {
          if (held.has(s.id)) return;
          const size = deskSize(s.scale);
          const y = rect.top + LIFT + rank * STEP;
          // a sticker whose picture changed is made again
          if (entries.get(s.id)?.sticker !== s.sticker) drop(s.id);
          const entry =
            entries.get(s.id) ??
            (() => {
              const e: Entry = {
                group: new THREE.Group(),
                art: art(s.sticker),
                shadow: shadowOf(),
                sticker: s.sticker,
                stickerId: s.stickerId,
                state: { selected: false, settled: null, size, y },
              };
              e.group.add(e.shadow, e.art);
              e.group.userData = { deskSticker: s.id };
              layer.add(e.group);
              entries.set(s.id, e);
              return e;
            })();
          const at = toDesk(rect, s.x, s.y);
          entry.state.size = size;
          entry.state.y = y;
          entry.group.position.set(at.x, y, at.z);
          entry.group.rotation.y = (-s.rotation * Math.PI) / 180;
          apply(entry, performance.now());
        });
    },
    ids: () => [...entries.keys()],
    flying: () => flights.length,
    where: (id) => {
      const e = entries.get(id);
      return e ? e.group.getWorldPosition(new THREE.Vector3()) : null;
    },
    slide: (id, x, z) => {
      const e = entries.get(id);
      if (!e) return null;
      const at = fromDesk(rect, x, z);
      const p = toDesk(rect, at.u, at.v);
      e.group.position.x = p.x;
      e.group.position.z = p.z;
      return at;
    },
    setSelected: (id) => {
      entries.forEach((e, key) => {
        e.state.selected = key === id;
        apply(e, performance.now());
      });
    },
    settleSticker: (stickerId) => {
      entries.forEach((e) => {
        if (e.stickerId === stickerId) e.state.settled = performance.now();
      });
    },
    take: (id) => {
      const e = entries.get(id);
      if (!e) return null;
      const from = e.group.getWorldPosition(new THREE.Vector3());
      held.add(id);
      drop(id);
      return { sticker: e.sticker, stickerId: e.stickerId, from, size: e.state.size };
    },
    fly: (f) => {
      const mesh = art(f.sticker);
      mesh.position.copy(f.from);
      mesh.scale.setScalar(f.size[0]);
      layer.add(mesh);
      flights.push({
        mesh,
        from: f.from,
        to: f.to,
        start: performance.now(),
        ms: f.ms,
        arc: f.arc,
        size: f.size,
        spin: f.spin,
        done: f.done ?? (() => undefined),
      });
    },
    tick: (now) => {
      const settling = [...entries.values()].filter((e) => e.state.settled !== null);
      settling.forEach((e) => apply(e, now));
      const finished = flights.filter((f) => now - f.start >= f.ms);
      const going = flights.filter((f) => now - f.start < f.ms);
      going.forEach((f) => {
        const k = (now - f.start) / f.ms;
        const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
        f.mesh.position.lerpVectors(f.from, f.to, e);
        f.mesh.position.y += f.arc * Math.sin(Math.PI * k);
        f.mesh.scale.setScalar(f.size[0] + (f.size[1] - f.size[0]) * e);
        f.mesh.rotation.z = (1 - e) * f.spin;
      });
      finished.forEach((f) => {
        flights.splice(flights.indexOf(f), 1);
        layer.remove(f.mesh);
        (f.mesh.material as THREE.Material).dispose();
        f.done();
      });
      return settling.length > 0 || going.length > 0;
    },
    dispose: () => {
      scene.remove(layer);
      geometry.dispose();
      soft.dispose();
      textures.forEach((t) => t.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}
