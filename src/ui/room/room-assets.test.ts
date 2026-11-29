import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import * as THREE from "three";
import { expect, test } from "vite-plus/test";
import { DESK, WINDOW } from "./layout.ts";
import { ROOM_ASSETS, parseManifest, type ModelName } from "./room-assets.ts";
import { STAND_INS } from "./stand-ins.ts";

const NAMES = Object.keys(ROOM_ASSETS);
const MODELS = Object.keys(STAND_INS) as ModelName[];

test("every model in the table has a stand-in, and only models do", () => {
  expect(MODELS.toSorted()).toEqual(
    NAMES.filter((n) => ROOM_ASSETS[n as keyof typeof ROOM_ASSETS].kind === "model").toSorted(),
  );
});

test("a manifest names files for known assets", () => {
  expect(parseManifest({ files: { plant: "plant.glb", "desk-wood": "wood/desk.webp" } })).toEqual({
    files: { plant: "plant.glb", "desk-wood": "wood/desk.webp" },
    problems: [],
  });
});

test("wrong entries are left out and told, the rest kept", () => {
  const m = parseManifest({
    files: {
      plant: "plant.png", // a picture for a model
      wall: "../secret.png", // outside public/room
      chair: "chair.glb", // no such asset
      laptop: "laptop.glb",
    },
  });
  expect(m.files).toEqual({ laptop: "laptop.glb" });
  expect(m.problems).toHaveLength(3);
});

test.each([null, [], "plant.glb", { files: ["plant.glb"] }, { files: { plant: 1 } }])(
  "a broken manifest (%j) is no files",
  (json) => {
    const m = parseManifest(json);
    expect(m.files).toEqual({});
    expect(m.problems.length).toBeGreaterThan(0);
  },
);

// every model has a stand-in for when its file is missing: a few plain boxes, with the nodes the
// scene needs of the file (the laptop's lid), its origin where the file's is (on what it stands)
test.each(MODELS)("%s has a plain stand-in with the nodes the scene moves", (name) => {
  const drawn = STAND_INS[name]();
  Object.entries<boolean>(ROOM_ASSETS[name].nodes)
    .filter(([, needed]) => needed)
    .forEach(([node]) => expect(drawn.getObjectByName(node)).toBeDefined());
  const meshes: THREE.Mesh[] = [];
  drawn.traverse((o) => {
    if (o instanceof THREE.Mesh) meshes.push(o);
  });
  expect(meshes.length).toBeGreaterThan(0);
  expect(meshes.length).toBeLessThanOrEqual(2);
  meshes.forEach((m) => expect(m.geometry).toBeInstanceOf(THREE.BoxGeometry));
});

test("the stand-ins stand where the files do: on the desk's top, over the floor, under the window", () => {
  const box = (name: (typeof MODELS)[number]) => new THREE.Box3().setFromObject(STAND_INS[name]());
  // things on the desk stand on their origin
  (["laptop", "lamp", "book-stand", "plant"] as const).forEach((name) =>
    expect(box(name).min.y).toBeCloseTo(0, 6),
  );
  // the desk's top is its origin, its legs reach the floor
  expect(box("desk").max.y).toBeCloseTo(0, 6);
  expect(box("desk").min.y).toBeCloseTo(-DESK.top, 6);
  expect(box("desk").max.x - box("desk").min.x).toBeGreaterThanOrEqual(DESK.w);
  // the window's frame leaves the window open (the sun comes through)
  expect(box("window-frame").max.y).toBeLessThan(-WINDOW.h / 2 + 0.01);
});

test("the lid opens round its hinge at the laptop's back edge", () => {
  const lid = STAND_INS.laptop().getObjectByName("lid");
  expect(lid?.position.z).toBeCloseTo(-0.21, 9);
  expect(lid?.rotation.x).toBe(0);
});

test.each(NAMES)("docs/room-assets.md describes %s", (name) => {
  expect(readFileSync("docs/room-assets.md", "utf8")).toContain(`\`${name}\``);
});

test("the shipped manifest is valid, names a file for every asset, and lists exactly the files in public/room", () => {
  const dir = "public/room";
  const m = parseManifest(JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8")));
  expect(m.problems).toEqual([]);
  expect(Object.keys(m.files).toSorted()).toEqual(NAMES.toSorted());
  const listed = Object.values(m.files).toSorted();
  const walk = (d: string): string[] =>
    readdirSync(d).flatMap((f) =>
      statSync(join(d, f)).isDirectory() ? walk(join(d, f)).map((x) => `${f}/${x}`) : [f],
    );
  expect(
    walk(dir)
      .filter((f) => f !== "manifest.json" && !f.endsWith(".bin"))
      .toSorted(),
  ).toEqual(listed);
  listed.forEach((f) => {
    expect(existsSync(join(dir, f))).toBe(true);
    // kept small: the files ship with the app
    expect(statSync(join(dir, f)).size).toBeLessThan(2_000_000);
  });
});
