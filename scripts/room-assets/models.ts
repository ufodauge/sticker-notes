import * as THREE from "three";
import {
  flipped,
  lathe,
  material,
  merged,
  mesh,
  planarUV,
  rod,
  roundedBox,
  roundedRect,
  slab,
} from "./kit.ts";

// The 3D desk's models, made from code the way a designer's files would be: sizes, origins and
// node names as docs/room-assets.md says. Soft, slightly rounded shapes in calm colours.

const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

// ---------------------------------------------------------------------------------------------
// desk: the top 3.2 × 1.7 (its upper face at y = 0, the origin in its middle), legs down to the
// floor at y = -0.75, an apron round under the top with the drawer's opening in the front

// what room-scene.ts draws in the desk's front (in the desk's own coordinates)
const DESK = {
  w: 3.2,
  d: 1.7,
  thick: 0.06,
  height: 0.75,
  // legs at the corners of the desk's grid (3.0 × 1.5)
  legX: 1.5,
  legZ: 0.75,
  // the apron's front face (the drawer's front lies just in front of it)
  front: 0.82,
  apronBottom: -0.24,
  // the opening the drawer slides out of
  hole: { x0: -1.31, x1: -0.29, y0: -0.215, y1: -0.09 },
} as const;

export function desk(): THREE.Group {
  const g = new THREE.Group();
  g.name = "desk";
  // the wood takes its picture in the file (gen-room-assets.ts puts desk-wood in): the top bare,
  // the legs and apron a darker stain of the same wood
  const top = material("desk-top", "#ffffff", 0.62);
  const frame = material("desk-frame", "#b48767", 0.7);

  const board = planarUV(slab(DESK.w, DESK.d, DESK.thick, 0.06, 0.014), 1.6, "x").translate(
    0,
    -DESK.thick,
    0,
  );
  g.add(merged("top", [board], top, true));

  const below = -DESK.thick;
  const apronH = below - DESK.apronBottom;
  const apronY = (below + DESK.apronBottom) / 2;
  const t = 0.04;
  const front = DESK.front - t / 2;
  const { x0, x1, y0, y1 } = DESK.hole;
  const outer = DESK.legX + 0.04;
  const r = 0.006;
  const apron = [
    // the front, round the drawer's opening
    roundedBox(x0 + outer, apronH, t, r, [(-outer + x0) / 2, apronY, front]),
    roundedBox(outer - x1, apronH, t, r, [(x1 + outer) / 2, apronY, front]),
    roundedBox(x1 - x0, below - y1, t, r, [(x0 + x1) / 2, (below + y1) / 2, front]),
    roundedBox(x1 - x0, y0 - DESK.apronBottom, t, r, [
      (x0 + x1) / 2,
      (y0 + DESK.apronBottom) / 2,
      front,
    ]),
    // the back and the sides, between the legs
    roundedBox(DESK.legX * 2, apronH, 0.03, r, [0, apronY, -DESK.legZ]),
    ...[-1, 1].map((s) => roundedBox(0.03, apronH, DESK.legZ * 2, r, [s * DESK.legX, apronY, 0])),
    // a thin bead along the front's foot
    roundedBox(outer * 2, 0.016, 0.012, 0.005, [0, DESK.apronBottom + 0.008, DESK.front + 0.004]),
  ].map((p) => planarUV(p, 1.6, "x"));

  // legs: square, softly rounded, tapering toward the floor
  const legH = DESK.height - DESK.thick;
  const legs = [-1, 1].flatMap((sx) =>
    [-1, 1].map((sz) => {
      const leg = roundedBox(0.08, legH, 0.08, 0.014);
      const p = leg.getAttribute("position");
      Array.from({ length: p.count }, (_, i) => i).forEach((i) => {
        const k = 0.62 + 0.38 * ((p.getY(i) + legH / 2) / legH);
        p.setXYZ(i, p.getX(i) * k, p.getY(i), p.getZ(i) * k);
      });
      leg.computeVertexNormals();
      leg.translate(sx * DESK.legX, below - legH / 2, sz * DESK.legZ);
      return planarUV(leg, 1.6, "y");
    }),
  );
  g.add(merged("frame", [...apron, ...legs], frame, true));
  return g;
}

// ---------------------------------------------------------------------------------------------
// laptop: 0.62 × 0.42, the body 0.02 thick; the lid hinged at the back edge (node `lid`, its
// origin on the hinge), the screen on the lid's underside (node `screen`)

export function laptop(): THREE.Group {
  const g = new THREE.Group();
  g.name = "laptop";
  const W = 0.62;
  const D = 0.42;
  const H = 0.02;
  const shell = material("aluminium", "#e4e2de", 0.45, { metalness: 0.1 });
  const keyMat = material("keys", "#4a4d54", 0.7);
  const wellMat = material("keyboard-well", "#1c1d21", 0.8);
  const pad = material("trackpad", "#d2d0cc", 0.3, { metalness: 0.05 });
  const dark = material("bezel", "#1d1f23", 0.5);

  g.add(merged("body", [slab(W, D, H, 0.028, 0.005)], shell));
  // a dark keyboard well with soft keys, and the trackpad in front of it
  const well = slab(0.55, 0.215, 0.001, 0.008).translate(0, H - 0.0006, -0.055);
  const cols = 14;
  const rows = 5;
  const kw = 0.55 / cols;
  const kd = 0.2 / rows;
  // a key: a plain flat box (thousands of rounded corners would be lost at this size)
  const key = (w: number, d: number, at: readonly [number, number, number]) =>
    new THREE.BoxGeometry(w, 0.0016, d).translate(...at);
  const keys = Array.from({ length: rows }, (_, row) => row).flatMap((row) => {
    // the space bar row: a wide key in the middle
    if (row === rows - 1) {
      const z = -0.055 - 0.1 + kd * (row + 0.5);
      return [
        ...[-5.5, -4.5, -3.5, 3.5, 4.5, 5.5].map((c) =>
          key(kw * 0.84, kd * 0.82, [c * kw, H + 0.0002, z]),
        ),
        key(kw * 6.8, kd * 0.82, [0, H + 0.0002, z]),
      ];
    }
    return Array.from({ length: cols }, (_, c) => c).map((c) =>
      key(kw * 0.84, kd * 0.82, [
        -0.275 + kw * (c + 0.5),
        H + 0.0002,
        -0.055 - 0.1 + kd * (row + 0.5),
      ]),
    );
  });
  g.add(merged("keyboard-well", [well], wellMat));
  g.add(merged("keys", keys, keyMat));
  g.add(merged("trackpad", [slab(0.17, 0.1, 0.0006, 0.01).translate(0, H - 0.0002, 0.135)], pad));
  // the hinge's barrel along the back edge
  g.add(
    merged(
      "hinge",
      [rod(v3(-0.24, H, -D / 2 + 0.008), v3(0.24, H, -D / 2 + 0.008), 0.0055, 10)],
      dark,
    ),
  );

  // the lid: shut it lies over the body (rotation 0); room-scene.ts turns it about x to open it
  const lid = new THREE.Group();
  lid.name = "lid";
  lid.position.set(0, H, -D / 2);
  lid.add(
    merged("lid-shell", [slab(W, D, 0.009, 0.028, 0.0035).translate(0, 0.002, D / 2)], shell),
  );
  // a little round mark on the lid's back
  lid.add(
    merged(
      "lid-mark",
      [
        new THREE.CircleGeometry(0.022, 24)
          .rotateX(-Math.PI / 2)
          .translate(0, 0.0112, D / 2 + 0.01),
      ],
      material("mark", "#eeece8", 0.25, { metalness: 0.3 }),
    ),
  );
  // the bezel and the screen face down when shut (toward the keys)
  lid.add(
    merged(
      "bezel",
      [
        new THREE.ShapeGeometry(roundedRect(0.6, 0.4, 0.022))
          .rotateX(Math.PI / 2)
          .translate(0, 0.0016, D / 2),
      ],
      dark,
    ),
  );
  const screen = mesh(
    "screen",
    new THREE.PlaneGeometry(0.555, 0.335).rotateX(Math.PI / 2).translate(0, 0.0012, D / 2 + 0.012),
    material("screen", "#141a24", 0.25, { emissive: "#c9dcf0", emissiveIntensity: 0 }),
  );
  screen.geometry.deleteAttribute("uv");
  lid.add(screen);
  g.add(lid);
  return g;
}

// ---------------------------------------------------------------------------------------------
// lamp: fits one grid cell (0.25 × 0.25), about 0.7 high; a weighted base, a jointed arm, a bell
// shade leaning toward the desk's middle (-x) and node `light` at the bulb

export function lamp(): THREE.Group {
  const g = new THREE.Group();
  g.name = "lamp";
  const paint = material("lamp-paint", "#7a9c82", 0.5, { metalness: 0.05 });
  const brass = material("brass", "#c9a35b", 0.32, { metalness: 0.65 });
  const lining = material("shade-lining", "#f4ead6", 0.8, { side: THREE.DoubleSide });
  const bulbMat = material("bulb", "#fff6e0", 0.3, { emissive: "#ffd9a0", emissiveIntensity: 0.6 });

  // a heavy round foot with a soft edge, and a brass collar where the arm rises
  g.add(
    merged(
      "base",
      [
        lathe(
          [
            [0, 0],
            [0.098, 0],
            [0.103, 0.006],
            [0.103, 0.02],
            [0.097, 0.03],
            [0.08, 0.036],
            [0.03, 0.04],
            [0, 0.041],
          ],
          32,
        ),
      ],
      paint,
    ),
  );
  const foot = v3(0.03, 0.04, 0.02);
  const elbow = v3(0.035, 0.43, -0.01);
  const head = v3(-0.005, 0.635, 0.01);
  g.add(
    merged(
      "joints",
      [
        lathe(
          [
            [0, 0.038],
            [0.018, 0.038],
            [0.018, 0.06],
            [0.011, 0.066],
            [0, 0.066],
          ],
          16,
        ).translate(foot.x, 0, foot.z),
        new THREE.SphereGeometry(0.016, 14, 10).translate(elbow.x, elbow.y, elbow.z),
        new THREE.SphereGeometry(0.013, 14, 10).translate(head.x, head.y, head.z),
      ],
      brass,
    ),
  );
  g.add(merged("arm", [rod(foot, elbow, 0.0085, 10), rod(elbow, head, 0.0075, 10)], paint));

  // the shade: a bell open at the bottom, tipped toward -x, lined in cream
  const shade = new THREE.Group();
  shade.name = "shade";
  shade.position.copy(head);
  shade.rotation.set(0.1, 0, -0.42);
  const bell = (
    [
      [0.012, 0.012],
      [0.03, 0.006],
      [0.055, -0.012],
      [0.074, -0.04],
      [0.086, -0.072],
      [0.09, -0.086],
    ] as const
  ).map(([r, y]) => [r * 0.88, y * 0.92] as const);
  // the profile runs downward, so the lathe faces inward: turned round for the outside
  shade.add(merged("shade", [flipped(lathe(bell, 28))], paint));
  shade.add(
    merged(
      "shade-lining",
      [
        lathe(
          bell.map(([r, y]) => [r * 0.94, y - 0.002] as const),
          28,
        ),
      ],
      lining,
    ),
  );
  shade.add(
    merged(
      "shade-rim",
      [new THREE.TorusGeometry(0.079, 0.0035, 6, 28).rotateX(Math.PI / 2).translate(0, -0.079, 0)],
      brass,
    ),
  );
  shade.add(
    merged("bulb", [new THREE.SphereGeometry(0.022, 16, 10).translate(0, -0.04, 0)], bulbMat),
  );
  // where the night light comes from: the bulb
  const light = new THREE.Object3D();
  light.name = "light";
  light.position.set(0, -0.045, 0);
  shade.add(light);
  g.add(shade);
  return g;
}

// ---------------------------------------------------------------------------------------------
// plant: on the window seat, about 0.5 across and 1 high; a terracotta pot on a saucer and a
// leafy plant of three stems (origin at the bottom of the saucer)

// one leaf, its base at the origin, lying along +z with its face up: curved, cupped, drooping
function leaf(
  length: number,
  width: number,
  droop: number,
  tone: THREE.Color,
): THREE.BufferGeometry {
  const along = 7;
  const across = 4;
  const pos: number[] = [];
  const col: number[] = [];
  const light = tone.clone().lerp(new THREE.Color("#9cc77a"), 0.35);
  const dark = tone.clone().lerp(new THREE.Color("#22452a"), 0.35);
  Array.from({ length: along + 1 }, (_, i) => i).forEach((i) => {
    const t = i / along;
    const half = width * 0.5 * Math.sin(Math.PI * t ** 0.75) * (1 - 0.15 * t);
    Array.from({ length: across + 1 }, (_, j) => j).forEach((j) => {
      const s = (j / across) * 2 - 1;
      pos.push(s * half, Math.abs(s) * half * 0.35 - droop * t * t * length, t * length);
      const c = dark
        .clone()
        .lerp(tone, Math.min(1, t * 2.5))
        .lerp(light, (1 - Math.abs(s)) * 0.3 * t);
      col.push(c.r, c.g, c.b);
    });
  });
  const index: number[] = [];
  Array.from({ length: along }, (_, i) => i).forEach((i) =>
    Array.from({ length: across }, (_, j) => j).forEach((j) => {
      const a = i * (across + 1) + j;
      const b = a + across + 1;
      index.push(a, b, a + 1, a + 1, b, b + 1);
    }),
  );
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

export function plant(): THREE.Group {
  const g = new THREE.Group();
  g.name = "plant";
  const clay = material("terracotta", "#c2724a", 0.88);
  const clayLight = material("terracotta-rim", "#d08a60", 0.85);
  const soil = material("soil", "#4a3326", 1);
  const leafMat = material("leaf", "#ffffff", 0.62, { vertexColors: true, side: THREE.DoubleSide });
  const stemMat = material("stem", "#5b6e3c", 0.8);

  g.add(
    merged(
      "saucer",
      [
        lathe(
          [
            [0, 0],
            [0.17, 0],
            [0.19, 0.008],
            [0.2, 0.03],
            [0.193, 0.032],
            [0.18, 0.016],
            [0, 0.016],
          ],
          32,
        ),
      ],
      clayLight,
    ),
  );
  g.add(
    merged(
      "pot",
      [
        lathe(
          [
            [0, 0.016],
            [0.135, 0.016],
            [0.145, 0.024],
            [0.178, 0.29],
          ],
          32,
        ),
      ],
      clay,
    ),
  );
  g.add(
    merged(
      "rim",
      [
        lathe(
          [
            [0.176, 0.285],
            [0.198, 0.29],
            [0.203, 0.3],
            [0.203, 0.345],
            [0.197, 0.352],
            [0.186, 0.352],
            [0.181, 0.335],
          ],
          32,
        ),
      ],
      clayLight,
    ),
  );
  g.add(
    merged(
      "soil",
      [new THREE.CircleGeometry(0.182, 32).rotateX(-Math.PI / 2).translate(0, 0.33, 0)],
      soil,
    ),
  );

  // three stems, leaning apart, with leaves all the way up
  const greens = ["#3f7d45", "#4b8a4c", "#367040", "#5a9650"].map((c) => new THREE.Color(c));
  const stems = [
    { lean: [0.06, 0.02], top: 0.86, leaves: 10 },
    { lean: [-0.1, 0.06], top: 0.72, leaves: 9 },
    { lean: [0.05, -0.09], top: 0.62, leaves: 8 },
    { lean: [-0.04, -0.03], top: 0.55, leaves: 6 },
    { lean: [0.1, 0.1], top: 0.5, leaves: 5 },
    { lean: [-0.11, -0.08], top: 0.46, leaves: 5 },
  ] as const;
  const leaves: THREE.BufferGeometry[] = [];
  const stemParts: THREE.BufferGeometry[] = [];
  const rand = (() => {
    const s = { v: 7 };
    return () => {
      s.v = (s.v * 16807) % 2147483647;
      return s.v / 2147483647;
    };
  })();
  stems.forEach((st, si) => {
    const from = v3(st.lean[0] * 0.15, 0.33, st.lean[1] * 0.15);
    const to = v3(st.lean[0], st.top, st.lean[1]);
    const mid = from
      .clone()
      .lerp(to, 0.5)
      .add(v3(st.lean[0] * 0.25, 0, st.lean[1] * 0.25));
    const curve = new THREE.QuadraticBezierCurve3(from, mid, to);
    stemParts.push(new THREE.TubeGeometry(curve, 6, 0.006, 5, false));
    Array.from({ length: st.leaves }, (_, i) => i).forEach((i) => {
      const t = 0.3 + (0.7 * (i + 1)) / st.leaves;
      const at = curve.getPoint(Math.min(1, t));
      const yaw = si * 2.1 + i * 2.4 + rand() * 0.5;
      const high = i / (st.leaves - 1);
      const size = 0.15 + 0.06 * Math.sin(Math.PI * Math.min(1, high * 1.1)) + rand() * 0.02;
      const l = leaf(
        size,
        size * 0.55,
        0.35 - high * 0.25,
        greens[(si + i) % greens.length] ?? new THREE.Color("#3f7d45"),
      );
      // leaning up: the top leaves more so
      l.rotateX(-(0.25 + high * 0.55));
      l.rotateY(yaw);
      l.translate(at.x, at.y, at.z);
      leaves.push(l);
      // a short stalk to the leaf
      stemParts.push(
        rod(at, at.clone().add(v3(Math.sin(yaw) * 0.025, 0.012, Math.cos(yaw) * 0.025)), 0.0035, 4),
      );
    });
  });
  // low leaves round the soil, falling over the rim
  Array.from({ length: 7 }, (_, i) => i).forEach((i) => {
    const yaw = i * 0.9 + 0.4;
    const l = leaf(0.17, 0.09, 0.5, greens[i % greens.length] ?? new THREE.Color("#3f7d45"));
    l.rotateX(-0.35);
    l.rotateY(yaw);
    l.translate(Math.sin(yaw) * 0.05, 0.34, Math.cos(yaw) * 0.05);
    leaves.push(l);
  });
  g.add(
    merged(
      "stems",
      stemParts.map((p) => p.toNonIndexed()),
      stemMat,
    ),
  );
  g.add(merged("leaves", leaves, leafMat));
  return g;
}

// ---------------------------------------------------------------------------------------------
// book stand: 0.5 × 0.25, two bookends at x = ±0.2 (their inner faces at ±0.195); the albums'
// spines (drawn in code, 0.06 thick, 0.34 high, 0.24 deep) stand between them

export function bookStand(): THREE.Group {
  const g = new THREE.Group();
  g.name = "book-stand";
  const paint = material("bookend-paint", "#a9bea6", 0.6);
  const ends = [-1, 1].map((side) => {
    // seen from the front: an upright with a rounded top on a foot that reaches outward
    const s = new THREE.Shape();
    // the bevel grows the outline by 0.003: drawn that much inside, the inner face lands on 0.195
    const inner = 0.198;
    const upright = 0.022;
    const foot = 0.05;
    const tall = 0.27;
    const r = 0.03;
    const at = (x: number, y: number) => [side * x, y] as const;
    s.moveTo(...at(inner, 0.003));
    s.lineTo(...at(inner + foot, 0.003));
    s.lineTo(...at(inner + foot, 0.026));
    s.quadraticCurveTo(...at(inner + upright, 0.03), ...at(inner + upright, 0.07));
    s.lineTo(...at(inner + upright, tall - r));
    s.quadraticCurveTo(...at(inner + upright, tall), ...at(inner + upright - r * 0.7, tall));
    s.lineTo(...at(inner, tall));
    s.closePath();
    const depth = 0.2;
    const shape = new THREE.ExtrudeGeometry(s, {
      depth: depth - 0.008,
      bevelEnabled: true,
      bevelThickness: 0.004,
      bevelSize: 0.003,
      bevelSegments: 2,
      curveSegments: 6,
    }).translate(0, 0, -(depth - 0.008) / 2);
    return shape;
  });
  g.add(merged("bookends", ends, paint));
  return g;
}

// ---------------------------------------------------------------------------------------------
// window frame: round the opening 2.07 × 1.8 at the window seat's back (the origin at the
// opening's middle, on the wall's face); the seat lies 1.0 below the origin. A sill on the seat,
// a mullion and transom, thin glazing bars, two brass handles. No glass: outside is the sky

export function windowFrame(): THREE.Group {
  const g = new THREE.Group();
  g.name = "window-frame";
  const paint = material("frame-paint", "#f4efe6", 0.55);
  const brass = material("handle-brass", "#c9a35b", 0.35, { metalness: 0.6 });
  const W = 2.07;
  const H = 1.8;
  const seat = -1.0;
  const x = W / 2;
  const y = H / 2;
  const r = 0.008;
  const deep = [-0.06, 0.05] as const;
  const zc = (deep[0] + deep[1]) / 2;
  const dz = deep[1] - deep[0];
  const parts = [
    // head and jambs: lapping a little over the opening's edges
    roundedBox(W + 0.06, 0.1, dz, r, [0, y - 0.02, zc]),
    roundedBox(0.1, H + 0.04, dz, r, [-x + 0.02, 0, zc]),
    roundedBox(0.1, H + 0.04, dz, r, [x - 0.02, 0, zc]),
    // the sill: a block resting on the seat up to just above the opening's foot, and the rail on it
    roundedBox(W + 0.02, 0.13, 0.11, 0.012, [0, seat + 0.065, 0.015]),
    roundedBox(W, 0.06, dz, r, [0, seat + 0.16, zc]),
    // mullion and transom
    roundedBox(0.065, H - 0.1, 0.06, r, [0, 0, 0]),
    roundedBox(W - 0.1, 0.05, 0.05, r, [0, 0.38, 0]),
    // glazing bars: each casement in four, each top light in two
    ...[-1, 1].flatMap((s) => [
      roundedBox(0.022, H - 0.14, 0.024, 0.004, [s * 0.52, 0, 0]),
      roundedBox(0.94, 0.022, 0.024, 0.004, [s * 0.52, -0.25, 0]),
    ]),
  ];
  g.add(merged("frame", parts, paint));
  g.add(
    merged(
      "handles",
      [-1, 1].flatMap((s) => [
        roundedBox(0.012, 0.07, 0.01, 0.004, [s * 0.017, -0.08, 0.035]),
        new THREE.SphereGeometry(0.011, 10, 8).translate(s * 0.017, -0.04, 0.04),
        new THREE.CylinderGeometry(0.008, 0.008, 0.012, 10)
          .rotateX(Math.PI / 2)
          .translate(s * 0.017, -0.04, 0.034),
      ]),
      brass,
    ),
  );
  return g;
}
