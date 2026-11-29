import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import * as THREE from "three";
import { toGlb, triangles, withPicture } from "./room-assets/kit.ts";
import { bookStand, desk, lamp, laptop, plant, windowFrame } from "./room-assets/models.ts";
import { deskWood, floorWood, wall } from "./room-assets/textures.ts";

// The 3D desk's (the app's desk at `/`) models and pictures, made from code the way a designer's files would
// be (docs/room-assets.md: metres, y up, the origins and named nodes there), written into
// public/room/ and listed in its manifest. The same files come out every time.
//
//   vp run gen:room                  all of them
//   vp run gen:room lamp wall        only these (the others, a designer's files, are left alone)

const dir = new URL("../public/room/", import.meta.url);
mkdirSync(new URL("textures/", dir), { recursive: true });

const models = { desk, laptop, lamp, plant, "book-stand": bookStand, "window-frame": windowFrame };
const pictures = { "desk-wood": deskWood, "floor-wood": floorWood, wall };
type Name = keyof typeof models | keyof typeof pictures;
const names = [...Object.keys(models), ...Object.keys(pictures)] as Name[];

const asked = process.argv.slice(2).filter((a) => a !== "--");
const unknown = asked.filter((a) => !(names as string[]).includes(a));
if (unknown.length > 0)
  throw new Error(`not made here: ${unknown.join(", ")} (${names.join(", ")})`);
const making = asked.length > 0 ? names.filter((n) => asked.includes(n)) : names;

const write = (file: string, bytes: Uint8Array, note = "") => {
  writeFileSync(new URL(file, dir), bytes);
  console.log(`${file.padEnd(26)} ${(bytes.byteLength / 1024).toFixed(1).padStart(7)} KB${note}`);
};

const made: Partial<Record<Name, string>> = {};
// the desk's model carries its own wood: the desk-wood picture, made even when not written
const wood = await deskWood();
for (const [name, draw] of Object.entries(pictures)) {
  if (!making.includes(name as Name)) continue;
  const file = `textures/${name}.png`;
  write(file, name === "desk-wood" ? wood : await draw());
  made[name as Name] = file;
}
// materials that take the wood in the file
const pictured: Partial<Record<keyof typeof models, readonly string[]>> = {
  desk: ["desk-top", "desk-frame"],
};
for (const [name, draw] of Object.entries(models)) {
  if (!making.includes(name as Name)) continue;
  const object = draw();
  const box = new THREE.Box3().setFromObject(object);
  const size = box.getSize(new THREE.Vector3());
  const glb = await toGlb(object);
  const materials = pictured[name as keyof typeof models];
  const file = `${name}.glb`;
  write(
    file,
    materials ? withPicture(glb, wood, materials) : glb,
    `  ${String(triangles(object)).padStart(6)} triangles  ` +
      `${size.x.toFixed(3)} × ${size.y.toFixed(3)} × ${size.z.toFixed(3)} m  ` +
      `y ${box.min.y.toFixed(3)}..${box.max.y.toFixed(3)}`,
  );
  made[name as Name] = file;
}

// the manifest keeps what else is listed, and lists what was made here
const manifestFile = new URL("manifest.json", dir);
const before = existsSync(manifestFile)
  ? (JSON.parse(readFileSync(manifestFile, "utf8")) as { files?: Record<string, string> }).files
  : undefined;
const files = Object.fromEntries(
  Object.entries({ ...before, ...made }).toSorted(
    ([a], [b]) => names.indexOf(a as Name) - names.indexOf(b as Name),
  ),
);
writeFileSync(manifestFile, `${JSON.stringify({ files }, null, 2)}\n`);
console.log("manifest.json");
