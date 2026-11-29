import * as THREE from "three";
import { ALBUM_LIMIT } from "../../core/album.ts";

// The albums on the three-dimensional desk: one spine in the book stand for each, and the open one
// lying on the desk. Another spine tapped, the open album goes back into its place in the stand
// (shrinking into its spine) and the other comes out of its own to lie open where it lay. After
// the last spine, while the stand has room, a blank one: tapped, a new album.

export type ShelfAlbum = { readonly id: string; readonly cover: string };

// the stand's places, along it between the bookends
const SLOT_X = (i: number) => -0.15 + i * 0.075;
const SPINE = { w: 0.06, h: 0.34, d: 0.24 };
const BACK_MS = 380;
const OUT_MS = 440;

// the open album: a cover and two pages (painted with the open spread)
export function makeAlbum(cover: string): THREE.Group {
  const g = new THREE.Group();
  const board = new THREE.Mesh(
    new THREE.BoxGeometry(0.98, 0.02, 0.68),
    new THREE.MeshStandardMaterial({ color: cover, roughness: 0.8 }),
  );
  board.name = "cover";
  board.position.y = 0.01;
  board.castShadow = true;
  board.receiveShadow = true;
  g.add(board);
  [-1, 1].forEach((side) => {
    const page = new THREE.Mesh(
      new THREE.BoxGeometry(0.46, 0.012, 0.64),
      new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.95 }),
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

// the blank spine's face toward the desk: a "+" pencilled on paper
const plusTexture = (): THREE.CanvasTexture => {
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 256;
  const g = c.getContext("2d");
  if (g) {
    g.fillStyle = "#f4efe4";
    g.fillRect(0, 0, 64, 256);
    g.strokeStyle = "#8a8378";
    g.lineWidth = 5;
    g.lineCap = "round";
    g.beginPath();
    g.moveTo(32, 112);
    g.lineTo(32, 144);
    g.moveTo(16, 128);
    g.lineTo(48, 128);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
};

type Pose = {
  readonly position: THREE.Vector3;
  readonly quaternion: THREE.Quaternion;
  readonly scale: THREE.Vector3;
};

type Flight = {
  readonly from: Pose;
  readonly to: Pose;
  readonly start: number;
  readonly ms: number;
  readonly done: () => void;
};

// the open album shrunk and stood up into a spine's place (its width becomes the spine's height,
// its thickness the spine's)
const INTO_SPINE = new THREE.Matrix4().compose(
  new THREE.Vector3(SPINE.w / 2, 0, 0),
  new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2),
  new THREE.Vector3(SPINE.h / 0.98, SPINE.w / 0.034, SPINE.d / 0.68),
);

const poseOf = (o: THREE.Object3D): Pose => ({
  position: o.position.clone(),
  quaternion: o.quaternion.clone(),
  scale: o.scale.clone(),
});

export type Shelf = {
  // the albums there are, in order, and the one to lie open
  readonly set: (albums: readonly ShelfAlbum[], open: string) => void;
  // the album the open book shows now (its pages are to be painted only when it is the open one)
  readonly shown: () => string | null;
  // an album on its way between the stand and the desk (or about to be)
  readonly busy: () => boolean;
  // a step of the flight between the stand and the desk; true while one is under way
  readonly tick: (now: number) => boolean;
  // a spine that can be seen (by the album's place in the stand, or the blank one)
  readonly spine: (which: number | "new") => THREE.Object3D | null;
};

export function createShelf(
  stand: THREE.Object3D,
  book: THREE.Object3D,
  hooks: {
    // the book put back where it lies on the desk
    readonly rest: () => void;
    // the open album's pages painted on the book
    readonly paint: () => void;
    readonly reduced: () => boolean;
    // something moved (the shadows are drawn again)
    readonly moved: () => void;
  },
): Shelf {
  const spines = new THREE.Group();
  stand.add(spines);
  const plus = plusTexture();
  const blankMat = [
    ...Array.from({ length: 4 }, () => new THREE.MeshStandardMaterial({ color: "#f4efe4" })),
    new THREE.MeshStandardMaterial({ map: plus, roughness: 0.9 }),
    new THREE.MeshStandardMaterial({ color: "#f4efe4" }),
  ];
  const s: {
    albums: readonly ShelfAlbum[];
    key: string;
    open: string | null;
    // the album the book is (or, flying back, was)
    shown: string | null;
    // the album whose spine is out of the stand (on the desk, or flying)
    out: string | null;
    flight: Flight | null;
  } = { albums: [], key: "", open: null, shown: null, out: null, flight: null };

  const spineOf = (id: string | null) =>
    spines.children.find((o) => o.userData.album === id && id !== null) ?? null;
  const showSpines = () =>
    spines.children.forEach((o) => {
      o.visible = o.userData.album === undefined || o.userData.album !== s.out;
    });

  const build = () => {
    spines.children.forEach((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        // the blank one's materials are kept, to be used again
        if (!Array.isArray(o.material)) o.material.dispose();
      }
    });
    spines.clear();
    s.albums.forEach((a, i) => {
      const spine = new THREE.Mesh(
        new THREE.BoxGeometry(SPINE.w, SPINE.h, SPINE.d),
        new THREE.MeshStandardMaterial({ color: a.cover, roughness: 0.8 }),
      );
      spine.position.set(SLOT_X(i), SPINE.h / 2, 0);
      spine.castShadow = true;
      spine.userData = { album: a.id };
      spines.add(spine);
    });
    if (s.albums.length < ALBUM_LIMIT) {
      const blank = new THREE.Mesh(
        new THREE.BoxGeometry(SPINE.w * 0.9, SPINE.h * 0.94, SPINE.d),
        blankMat,
      );
      blank.position.set(SLOT_X(s.albums.length), (SPINE.h * 0.94) / 2, 0);
      blank.castShadow = true;
      blank.userData = { thing: "new-album" };
      spines.add(blank);
    }
    showSpines();
    hooks.moved();
  };

  const coverOf = (id: string | null) => s.albums.find((a) => a.id === id)?.cover;
  const dress = (id: string) => {
    const board = book.getObjectByName("cover");
    const colour = coverOf(id);
    if (
      board instanceof THREE.Mesh &&
      board.material instanceof THREE.MeshStandardMaterial &&
      colour
    )
      board.material.color.set(colour);
  };
  const contact = (on: boolean) => {
    const c = book.getObjectByName("contact");
    if (c) c.visible = on;
  };
  const onDesk = (): Pose => {
    hooks.rest();
    book.quaternion.identity();
    book.scale.setScalar(1);
    return poseOf(book);
  };
  const inStand = (spine: THREE.Object3D): Pose => {
    spine.updateWorldMatrix(true, false);
    const m = spine.matrixWorld.clone().multiply(INTO_SPINE);
    const pose = {
      position: new THREE.Vector3(),
      quaternion: new THREE.Quaternion(),
      scale: new THREE.Vector3(),
    };
    m.decompose(pose.position, pose.quaternion, pose.scale);
    return pose;
  };
  const fly = (from: Pose, to: Pose, ms: number, done: () => void) => {
    s.flight = { from, to, start: performance.now(), ms, done };
    contact(false);
  };

  // the open album lies on the desk as the one to be open, at once
  const settle = (id: string) => {
    s.flight = null;
    s.shown = id;
    s.out = id;
    dress(id);
    onDesk();
    contact(true);
    showSpines();
    hooks.paint();
    hooks.moved();
  };

  // the one there now goes back to its place; then the one to be open comes out of its own
  const comeOut = () => {
    const target = s.open;
    const spine = spineOf(target);
    if (!target) return;
    if (!spine || hooks.reduced()) {
      settle(target);
      return;
    }
    s.shown = target;
    s.out = target;
    dress(target);
    hooks.paint();
    showSpines();
    const desk = onDesk();
    fly(inStand(spine), desk, OUT_MS, () => settle(target));
  };
  const swap = () => {
    const spine = spineOf(s.shown);
    if (!spine || hooks.reduced()) {
      comeOut();
      return;
    }
    const desk = onDesk();
    fly(desk, inStand(spine), BACK_MS, () => {
      s.out = null;
      showSpines();
      comeOut();
    });
  };

  return {
    set: (albums, open) => {
      const key = albums.map((a) => `${a.id}:${a.cover}`).join(",");
      s.albums = albums;
      s.open = open;
      if (key !== s.key) {
        s.key = key;
        build();
      }
      if (s.shown === null) settle(open);
      else if (s.shown === open && !s.flight) dress(open);
    },
    shown: () => s.shown,
    busy: () => s.flight !== null || (s.open !== null && s.shown !== s.open),
    tick: (now) => {
      const f = s.flight;
      if (!f) {
        if (s.open !== null && s.shown !== s.open) swap();
        return s.flight !== null;
      }
      const k = Math.min(1, (now - f.start) / f.ms);
      const ease = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
      // up off the desk in an arc on the way
      const lift = Math.sin(Math.PI * k) * 0.25;
      book.position.lerpVectors(f.from.position, f.to.position, ease).setY(book.position.y + lift);
      book.quaternion.slerpQuaternions(f.from.quaternion, f.to.quaternion, ease);
      book.scale.lerpVectors(f.from.scale, f.to.scale, ease);
      hooks.moved();
      if (k >= 1) {
        s.flight = null;
        f.done();
      }
      return true;
    },
    spine: (which) => {
      const o =
        which === "new"
          ? spines.children.find((x) => x.userData.thing === "new-album")
          : spineOf(s.albums[which]?.id ?? null);
      return o?.visible ? o : null;
    },
  };
}
