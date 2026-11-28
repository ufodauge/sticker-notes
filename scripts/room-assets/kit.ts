import * as THREE from "three";
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries, mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";

// Small tools for making the 3D desk's models from code (see scripts/gen-room-assets.ts):
// shapes with soft edges, merging parts that share a material, exporting a binary glTF.

// GLTFExporter reads its buffers with the browser's FileReader; Node has Blob but no FileReader
class NodeFileReader {
  result: ArrayBuffer | string | null = null;
  onloadend: (() => void) | null = null;
  readAsArrayBuffer(blob: Blob) {
    void blob.arrayBuffer().then((b) => {
      this.result = b;
      this.onloadend?.();
    });
  }
  readAsDataURL(blob: Blob) {
    void blob.arrayBuffer().then((b) => {
      this.result = `data:${blob.type};base64,${Buffer.from(b).toString("base64")}`;
      this.onloadend?.();
    });
  }
}
Object.assign(globalThis, { FileReader: NodeFileReader });

export const material = (
  name: string,
  color: string,
  roughness: number,
  extra: THREE.MeshStandardMaterialParameters = {},
): THREE.MeshStandardMaterial =>
  new THREE.MeshStandardMaterial({ name, color, roughness, metalness: 0, ...extra });

export const mesh = (
  name: string,
  geometry: THREE.BufferGeometry,
  m: THREE.Material,
): THREE.Mesh => {
  const o = new THREE.Mesh(geometry, m);
  o.name = name;
  return o;
};

// Parts that share one material, as one mesh (fewer draw calls). `uv`: keep texture coordinates
// (else they are dropped, which keeps the file small).
export function merged(
  name: string,
  parts: readonly THREE.BufferGeometry[],
  m: THREE.Material,
  uv = false,
): THREE.Mesh {
  const ready = parts.map((p) => {
    const g = p.index ? p : mergeVertices(p, 1e-6);
    if (!uv) g.deleteAttribute("uv");
    Object.keys(g.attributes)
      .filter((a) => !["position", "normal", "uv", "color"].includes(a))
      .forEach((a) => g.deleteAttribute(a));
    return g;
  });
  const geometry = mergeGeometries(ready, false);
  if (!geometry) throw new Error(`${name}: the parts do not merge`);
  return mesh(name, geometry, m);
}

// a box with rounded edges and corners, centred on (x, y, z)
export const roundedBox = (
  w: number,
  h: number,
  d: number,
  radius: number,
  at: readonly [number, number, number] = [0, 0, 0],
): THREE.BufferGeometry =>
  new RoundedBoxGeometry(w, h, d, 2, Math.min(radius, w / 2, h / 2, d / 2) * 0.999).translate(
    ...at,
  );

export function roundedRect(w: number, d: number, r: number): THREE.Shape {
  const s = new THREE.Shape();
  const x = w / 2;
  const y = d / 2;
  s.moveTo(-x + r, -y);
  s.lineTo(x - r, -y);
  s.absarc(x - r, -y + r, r, -Math.PI / 2, 0, false);
  s.lineTo(x, y - r);
  s.absarc(x - r, y - r, r, 0, Math.PI / 2, false);
  s.lineTo(-x + r, y);
  s.absarc(-x + r, y - r, r, Math.PI / 2, Math.PI, false);
  s.lineTo(-x, -y + r);
  s.absarc(-x + r, -y + r, r, Math.PI, Math.PI * 1.5, false);
  return s;
}

// A flat slab lying on y = 0 up to y = h: w across (x), d deep (z), its corners rounded by r seen
// from above, its edges softened by `bevel`.
export function slab(w: number, d: number, h: number, r: number, bevel = 0): THREE.BufferGeometry {
  const s = roundedRect(w - 2 * bevel, d - 2 * bevel, Math.max(0.002, r - bevel));
  const g = new THREE.ExtrudeGeometry(s, {
    depth: Math.max(0.0005, h - 2 * bevel),
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
    curveSegments: 5,
  });
  // the extrusion runs along z: stand it up along y
  g.rotateX(-Math.PI / 2);
  g.translate(0, bevel, 0);
  return g;
}

// a round rod from a to b
export function rod(
  a: THREE.Vector3,
  b: THREE.Vector3,
  r: number,
  segments = 10,
  r2 = r,
): THREE.BufferGeometry {
  const dir = b.clone().sub(a);
  const g = new THREE.CylinderGeometry(r2, r, dir.length(), segments, 1, false);
  g.applyQuaternion(
    new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()),
  );
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return g;
}

// a round thing turned on a lathe: points (radius, height) from the bottom up
export const lathe = (points: readonly (readonly [number, number])[], segments = 24) =>
  new THREE.LatheGeometry(
    points.map(([r, y]) => new THREE.Vector2(r, y)),
    segments,
  );

// the same surface facing the other way (a lining)
export function flipped(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const f = g.index ? g : mergeVertices(g);
  const idx = f.index;
  if (!idx) throw new Error("no index");
  const a = Array.from(idx.array);
  Array.from({ length: a.length / 3 }, (_, i) => i).forEach((i) => {
    const t = a[i * 3 + 1] ?? 0;
    a[i * 3 + 1] = a[i * 3 + 2] ?? 0;
    a[i * 3 + 2] = t;
  });
  f.setIndex(a);
  const n = f.getAttribute("normal");
  Array.from({ length: n.count }, (_, i) => i).forEach((i) =>
    n.setXYZ(i, -n.getX(i), -n.getY(i), -n.getZ(i)),
  );
  return f;
}

// Texture coordinates laid flat on each face (by the face's facing), `size` metres to one picture.
// The picture's x runs along `grain` where the face allows it (the wood's grain follows the
// board's length).
export function planarUV(
  g: THREE.BufferGeometry,
  size: number,
  grain: "x" | "y" | "z",
): THREE.BufferGeometry {
  const p = g.getAttribute("position");
  const n = g.getAttribute("normal");
  const uv = new Float32Array(p.count * 2);
  const axes = ["x", "y", "z"] as const;
  Array.from({ length: p.count }, (_, i) => i).forEach((i) => {
    const v = { x: p.getX(i), y: p.getY(i), z: p.getZ(i) };
    const nn = [Math.abs(n.getX(i)), Math.abs(n.getY(i)), Math.abs(n.getZ(i))];
    const facing = axes[nn.indexOf(Math.max(...nn))] ?? "y";
    const others = axes.filter((a) => a !== facing);
    const u = others.includes(grain) ? grain : (others[0] ?? "x");
    const w = others.find((a) => a !== u) ?? "z";
    uv[i * 2] = v[u] / size;
    uv[i * 2 + 1] = v[w] / size;
  });
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  return g;
}

export const triangles = (o: THREE.Object3D): number => {
  const count = { n: 0 };
  o.traverse((m) => {
    if (m instanceof THREE.Mesh) {
      const g: THREE.BufferGeometry = m.geometry;
      count.n += (g.index ? g.index.count : g.getAttribute("position").count) / 3;
    }
  });
  return count.n;
};

export async function toGlb(o: THREE.Object3D): Promise<Uint8Array> {
  const glb = await new GLTFExporter().parseAsync(o, { binary: true });
  if (!(glb instanceof ArrayBuffer)) throw new Error("expected a binary glTF");
  return new Uint8Array(glb);
}

// Puts a picture into a binary glTF as the base colour of the named materials (GLTFExporter needs
// a browser's canvas for pictures; this writes it in directly). The picture repeats.
export function withPicture(
  glb: Uint8Array,
  png: Uint8Array,
  materials: readonly string[],
): Uint8Array {
  const view = new DataView(glb.buffer, glb.byteOffset, glb.byteLength);
  const jsonLength = view.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + jsonLength))) as {
    buffers: { byteLength: number }[];
    bufferViews: { buffer: number; byteOffset: number; byteLength: number }[];
    images?: unknown[];
    samplers?: unknown[];
    textures?: unknown[];
    materials: { name?: string; pbrMetallicRoughness?: Record<string, unknown> }[];
  };
  const binStart = 20 + jsonLength;
  const binLength = view.getUint32(binStart, true);
  const bin = glb.subarray(binStart + 8, binStart + 8 + binLength);
  const pad = (n: number) => (4 - (n % 4)) % 4;
  const offset = bin.byteLength;
  const newBin = new Uint8Array(offset + png.byteLength + pad(png.byteLength));
  newBin.set(bin, 0);
  newBin.set(png, offset);
  json.bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: png.byteLength });
  json.buffers[0] = { byteLength: newBin.byteLength };
  json.images = [
    ...(json.images ?? []),
    { mimeType: "image/png", bufferView: json.bufferViews.length - 1 },
  ];
  json.samplers = [
    ...(json.samplers ?? []),
    { magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 },
  ];
  json.textures = [
    ...(json.textures ?? []),
    { sampler: json.samplers.length - 1, source: json.images.length - 1 },
  ];
  const texture = json.textures.length - 1;
  const found = json.materials.filter((m) => m.name !== undefined && materials.includes(m.name));
  if (found.length !== materials.length)
    throw new Error(`no material named ${materials.join(", ")}`);
  found.forEach((m) => {
    m.pbrMetallicRoughness = { ...m.pbrMetallicRoughness, baseColorTexture: { index: texture } };
  });
  const text = new TextEncoder().encode(JSON.stringify(json));
  const jsonChunk = new Uint8Array(text.byteLength + pad(text.byteLength)).fill(0x20);
  jsonChunk.set(text);
  const total = 12 + 8 + jsonChunk.byteLength + 8 + newBin.byteLength;
  const out = new Uint8Array(total);
  const o = new DataView(out.buffer);
  o.setUint32(0, 0x46546c67, true);
  o.setUint32(4, 2, true);
  o.setUint32(8, total, true);
  o.setUint32(12, jsonChunk.byteLength, true);
  o.setUint32(16, 0x4e4f534a, true);
  out.set(jsonChunk, 20);
  const b = 20 + jsonChunk.byteLength;
  o.setUint32(b, newBin.byteLength, true);
  o.setUint32(b + 4, 0x004e4942, true);
  out.set(newBin, b + 8);
  return out;
}
