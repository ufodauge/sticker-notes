import { describe, expect, test } from "vite-plus/test";
import type { Album, Page, Placement } from "./album.ts";
import { parseBackup, planMerge, serializeBackup, type BackupData } from "./backup.ts";
import { SURFACES } from "./surface.ts";
import { encodeBody, stickerIdOf } from "./payload.ts";
import { FIXTURES } from "./testing/fixtures.ts";

const A: Album = { id: "A", cover: "navy", order: 0, created: "2026-11-01" };
const FRESH = { id: "F", created: "2026-11-29" };

async function sample(): Promise<BackupData> {
  const stickers = await Promise.all(
    Object.values(FIXTURES).map(async (s, i) => {
      const body = encodeBody(s);
      return {
        id: await stickerIdOf(body),
        body,
        origin: i === 0 ? ("mine" as const) : ("received" as const),
        receivedAt: i === 0 ? null : "2026-11-23",
      };
    }),
  );
  const pages: Page[] = [{ id: "p1", order: 0, albumId: "A" }];
  const first = stickers[1];
  const placements: Placement[] = first
    ? [
        {
          id: "pl1",
          pageId: "p1",
          stickerId: first.id,
          x: 0.3,
          y: 0.4,
          scale: 2,
          rotation: -12,
          z: 1,
        },
      ]
    : [];
  return { stickers, albums: [A], pages, placements };
}

describe("backup", () => {
  test("round trip", async () => {
    const data = await sample();
    const r = await parseBackup(serializeBackup(data, new Date("2026-11-23T00:00:00Z")));
    expect(r).toEqual({ ok: true, data, skipped: 0 });
  });

  test("a sticker in the drawer stays in the drawer", async () => {
    const data = await sample();
    const [first, ...rest] = data.stickers;
    if (!first) throw new Error("no sticker");
    const withDrawer = { ...data, stickers: [{ ...first, drawer: true as const }, ...rest] };
    const r = await parseBackup(serializeBackup(withDrawer, new Date("2026-11-27T00:00:00Z")));
    expect(r.ok && r.data.stickers[0]?.drawer).toBe(true);
    expect(r.ok && r.data.stickers[1]?.drawer).toBeUndefined();
  });

  test("rejects non-backups and newer versions", async () => {
    expect(await parseBackup("nope")).toEqual({ ok: false, reason: "not-json" });
    expect(await parseBackup("{}")).toEqual({ ok: false, reason: "not-backup" });
    expect(await parseBackup('{"format":"sticker-notes-backup","version":4}')).toEqual({
      ok: false,
      reason: "newer-version",
    });
  });

  test("skips tampered stickers and dangling placements", async () => {
    const data = await sample();
    const json = JSON.parse(serializeBackup(data, new Date())) as {
      stickers: { id: string; body: string }[];
      placements: unknown[];
    };
    const s0 = json.stickers[0];
    const s1 = json.stickers[1];
    if (!s0 || !s1) throw new Error();
    s0.id = "0".repeat(32);
    s1.body = "!!!";
    json.placements.push({
      id: "x",
      pageId: "missing",
      stickerId: "0".repeat(32),
      x: 0,
      y: 0,
      scale: 1,
      rotation: 0,
      z: 1,
    });
    const r = await parseBackup(JSON.stringify(json));
    expect(r.ok && r.data.stickers.length).toBe(data.stickers.length - 2);
    expect(r.ok && r.data.placements).toEqual([]);
    expect(r.ok && r.skipped).toBe(4);
  });

  test("merge never duplicates stickers or double-places one", async () => {
    const data = await sample();
    const again = planMerge(data, data, FRESH);
    expect(again).toEqual({ stickers: [], albums: [], pages: [], placements: [] });

    const empty: BackupData = {
      stickers: [],
      albums: [A],
      pages: [{ id: "mine", order: 0, albumId: "A" }],
      placements: [],
    };
    const plan = planMerge(empty, data, FRESH);
    expect(plan.stickers).toHaveLength(data.stickers.length);
    expect(plan.pages).toEqual([{ id: "p1", order: 1, albumId: "A" }]);
    expect(plan.placements).toHaveLength(1);
  });
});

describe("backup parsing details", () => {
  const header = { format: "sticker-notes-backup", version: 1 };

  test("a file without lists is an empty backup", async () => {
    expect(await parseBackup(JSON.stringify(header))).toEqual({
      ok: true,
      data: { stickers: [], albums: [], pages: [], placements: [] },
      skipped: 0,
    });
  });

  test("files over 20 MiB are rejected before parsing", async () => {
    const limit = 20 * 1024 * 1024;
    expect(await parseBackup("x".repeat(limit + 1))).toEqual({ ok: false, reason: "too-large" });
    expect(await parseBackup("x".repeat(limit))).toEqual({ ok: false, reason: "not-json" });
  });

  test("malformed entries are skipped and counted, never thrown", async () => {
    const data = await sample();
    const base = JSON.parse(serializeBackup(data, new Date())) as Record<string, unknown[]>;
    const json = {
      ...base,
      stickers: [...(base.stickers ?? []), null, 5, {}, { id: "x", body: "", origin: "mine" }],
      pages: [...(base.pages ?? []), null, { id: "", order: 1 }, { id: "q", order: "x" }],
      placements: [...(base.placements ?? []), "nope", { id: "z" }],
    };
    const r = await parseBackup(JSON.stringify(json));
    expect(r.ok && r.data).toEqual(data);
    expect(r.ok && r.skipped).toBe(4 + 3 + 2);
  });

  test("a sticker is placed at most once; extra placements are skipped", async () => {
    const data = await sample();
    const first = data.placements[0] as Placement;
    const json = JSON.parse(serializeBackup(data, new Date())) as { placements: unknown[] };
    json.placements.push({ ...first, id: "second" });
    const r = await parseBackup(JSON.stringify(json));
    expect(r.ok && r.data.placements).toEqual([first]);
    expect(r.ok && r.skipped).toBe(1);
  });

  test("receivedAt is kept when it is a valid date", async () => {
    const data = await sample();
    const [mine, received] = data.stickers;
    if (!mine || !received) throw new Error();
    const entry = (s: typeof mine, origin: string, receivedAt: unknown) => ({
      id: s.id,
      body: btoa(String.fromCharCode(...s.body)),
      origin,
      receivedAt,
    });
    const parse = async (e: object) => {
      const r = await parseBackup(JSON.stringify({ ...header, stickers: [e] }));
      return r.ok ? r.data.stickers[0]?.receivedAt : "failed";
    };
    expect(await parse(entry(received, "received", "2026-11-23"))).toBe("2026-11-23");
    expect(await parse(entry(received, "received", "x2026-11-23"))).toBeNull();
    expect(await parse(entry(received, "received", "2026-11-23x"))).toBeNull();
    expect(await parse(entry(received, "received", "2026-1-23"))).toBeNull();
    expect(await parse(entry(received, "received", null))).toBeNull();
    expect(await parse(entry(mine, "mine", "2026-11-23"))).toBe("2026-11-23");
  });
});

describe("planMerge details", () => {
  const pl = (id: string, stickerId: string, pageId = "p1"): Placement => ({
    id,
    pageId,
    stickerId,
    x: 0.5,
    y: 0.5,
    scale: 1,
    rotation: 0,
    z: 1,
  });
  const none: BackupData = { stickers: [], albums: [A], pages: [], placements: [] };

  test("incoming pages are appended in their own order after the existing ones", () => {
    const current: BackupData = {
      ...none,
      pages: [
        { id: "a", order: 4, albumId: "A" },
        { id: "b", order: 2, albumId: "A" },
      ],
    };
    const incoming: BackupData = {
      ...none,
      pages: [
        { id: "n3", order: 30, albumId: "A" },
        { id: "a", order: 0, albumId: "A" },
        { id: "n1", order: 10, albumId: "A" },
        { id: "n2", order: 20, albumId: "A" },
      ],
    };
    expect(planMerge(current, incoming, FRESH).pages).toEqual([
      { id: "n1", order: 5, albumId: "A" },
      { id: "n2", order: 6, albumId: "A" },
      { id: "n3", order: 7, albumId: "A" },
    ]);
  });

  test("a placement id already in use is dropped", () => {
    const current: BackupData = {
      ...none,
      pages: [{ id: "p1", order: 0, albumId: "A" }],
      placements: [pl("same", "s1")],
    };
    const incoming: BackupData = { ...none, placements: [pl("same", "s2")] };
    expect(planMerge(current, incoming, FRESH).placements).toEqual([]);
  });

  test("a sticker that is already placed is not placed twice", () => {
    const current: BackupData = {
      ...none,
      pages: [{ id: "p1", order: 0, albumId: "A" }],
      placements: [pl("a", "s1")],
    };
    const incoming: BackupData = { ...none, placements: [pl("b", "s1"), pl("c", "s2")] };
    expect(planMerge(current, incoming, FRESH).placements.map((p) => p.id)).toEqual(["c"]);
  });

  test("placements need a page that exists now or is being added", () => {
    const incoming: BackupData = {
      ...none,
      pages: [{ id: "new", order: 0, albumId: "A" }],
      placements: [pl("a", "s1", "new"), pl("b", "s2", "ghost")],
    };
    expect(planMerge(none, incoming, FRESH).placements.map((p) => p.id)).toEqual(["a"]);
  });

  test("stickers off the album need no page, and a surface takes only as many as it holds", () => {
    const cap = SURFACES.desk.capacity;
    const current: BackupData = {
      ...none,
      placements: Array.from({ length: cap - 2 }, (_, i) => pl(`n${i}`, `s${i}`, "surface:desk")),
    };
    const incoming: BackupData = {
      ...none,
      placements: [
        pl("a", "t1", "surface:desk"),
        pl("b", "t2", "surface:desk"),
        pl("c", "t3", "surface:desk"),
        pl("d", "t4", "p1"),
      ],
    };
    const plan = planMerge(
      { ...current, pages: [{ id: "p1", order: 0, albumId: "A" }] },
      incoming,
      FRESH,
    );
    expect(plan.placements.map((p) => p.id)).toEqual(["a", "b", "d"]);
  });
});

describe("surfaces in a backup", () => {
  test("a sticker on the desk is kept; one on a surface that is no more is skipped", async () => {
    const data = await sample();
    const ids = data.stickers.map((st) => st.id);
    const at = (id: string, stickerId: string, pageId: string): Placement => ({
      id,
      pageId,
      stickerId,
      x: 0.5,
      y: 0.5,
      scale: 2,
      rotation: 0,
      z: 1,
    });
    const placements = [
      at("d1", ids[0] ?? "", "surface:desk"),
      at("l1", ids[1] ?? "", "surface:desk"),
      at("x1", ids[2] ?? "", "surface:laptop"),
    ];
    const r = await parseBackup(serializeBackup({ ...data, placements }, new Date()));
    expect(r.ok && r.data.placements.map((p) => p.id)).toEqual(["d1", "l1"]);
    expect(r.ok && r.skipped).toBe(1);
    expect(r.ok && r.data.pages).toEqual(data.pages);
  });
});

describe("albums in a backup", () => {
  const album = (id: string, order: number, cover: Album["cover"] = "navy"): Album => ({
    id,
    cover,
    order,
    created: "2026-11-01",
  });
  const page = (id: string, albumId: string, order = 0): Page => ({ id, order, albumId });
  const none: BackupData = { stickers: [], albums: [], pages: [], placements: [] };
  const v2 = (pages: readonly { id: string; order: number }[]) =>
    JSON.stringify({ format: "sticker-notes-backup", version: 2, pages, placements: [] });

  test("a version 3 file carries its albums and each page's album", async () => {
    const data: BackupData = {
      ...none,
      albums: [album("A", 0), album("B", 1, "moss")],
      pages: [page("p1", "A"), page("p2", "B")],
    };
    expect(await parseBackup(serializeBackup(data, new Date()))).toEqual({
      ok: true,
      data,
      skipped: 0,
    });
  });

  test("a page of a file from before albums names none, until merged", async () => {
    const r = await parseBackup(v2([{ id: "p1", order: 3 }]));
    expect(r.ok && r.data.albums).toEqual([]);
    expect(r.ok && r.data.pages).toEqual([{ id: "p1", order: 3, albumId: "" }]);
  });

  test("a file from before albums arrives as one album of its own", async () => {
    const r = await parseBackup(
      v2([
        { id: "o2", order: 7 },
        { id: "o1", order: 2 },
      ]),
    );
    if (!r.ok) throw new Error("not read");
    const current: BackupData = { ...none, albums: [album("A", 0)], pages: [page("p", "A")] };
    const plan = planMerge(current, r.data, FRESH);
    expect(plan.albums).toEqual([{ id: "F", cover: "brick", order: 1, created: "2026-11-29" }]);
    expect(plan.pages).toEqual([page("o1", "F", 0), page("o2", "F", 1)]);
    // read again: nothing new, no album
    const again = planMerge(
      {
        ...current,
        albums: [...current.albums, ...plan.albums],
        pages: [...current.pages, ...plan.pages],
      },
      r.data,
      { ...FRESH, id: "G" },
    );
    expect(again).toEqual({ stickers: [], albums: [], pages: [], placements: [] });
  });

  test("on a blank start the file's first album goes into the empty one", async () => {
    const blank: BackupData = { ...none, albums: [album("mine", 0)] };
    const old = await parseBackup(v2([{ id: "o1", order: 0 }]));
    if (!old.ok) throw new Error("not read");
    const fromOld = planMerge(blank, old.data, FRESH);
    expect(fromOld.albums).toEqual([]);
    expect(fromOld.pages).toEqual([page("o1", "mine")]);

    const file: BackupData = {
      ...none,
      albums: [album("B", 1, "violet"), album("A", 0, "moss")],
      pages: [page("pa", "A"), page("pb", "B")],
    };
    const plan = planMerge(blank, file, FRESH);
    expect(plan.albums).toEqual([
      { ...album("mine", 0), cover: "moss" },
      { ...album("B", 1, "violet"), order: 1 },
    ]);
    expect(plan.pages).toEqual([page("pa", "mine"), page("pb", "B")]);
  });

  test("an album already here takes the file's new pages after its own", () => {
    const current: BackupData = { ...none, albums: [album("A", 0)], pages: [page("p", "A", 4)] };
    const file: BackupData = {
      ...none,
      albums: [album("A", 0)],
      pages: [page("p", "A", 0), page("q", "A", 1)],
    };
    const plan = planMerge(current, file, FRESH);
    expect(plan.albums).toEqual([]);
    expect(plan.pages).toEqual([page("q", "A", 5)]);
  });

  test("past the stand's limit, the rest go into the last album there is room for", () => {
    const ours = [album("A", 0), album("B", 1), album("C", 2), album("D", 3)];
    const current: BackupData = { ...none, albums: ours, pages: [page("p", "A")] };
    const file: BackupData = {
      ...none,
      albums: [album("X", 0, "ochre"), album("Y", 1), album("Z", 2)],
      pages: [page("px", "X"), page("py", "Y"), page("pz", "Z")],
    };
    const plan = planMerge(current, file, FRESH);
    expect(plan.albums.map((a) => [a.id, a.order])).toEqual([["X", 4]]);
    expect(plan.pages.map((p) => [p.id, p.albumId, p.order])).toEqual([
      ["px", "X", 0],
      ["py", "X", 1],
      ["pz", "X", 2],
    ]);
  });

  test("placements go with their pages into whichever album those went", async () => {
    const data = await sample();
    const old = JSON.parse(serializeBackup(data, new Date())) as Record<string, unknown>;
    const r = await parseBackup(JSON.stringify({ ...old, version: 2, albums: undefined }));
    if (!r.ok) throw new Error("not read");
    const plan = planMerge({ ...none, albums: [album("mine", 0)] }, r.data, FRESH);
    expect(plan.pages).toEqual([page("p1", "mine")]);
    expect(plan.placements).toEqual(data.placements);
  });
});
