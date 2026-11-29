/// <reference lib="dom" />
import { expect, test, type Page } from "@playwright/test";
import { decodeFragment, encodeBody, stickerIdOf } from "../src/core/payload.ts";
import { fragmentOf, receive, receiveToPocket, stickFromPocket } from "./helpers.ts";

// Several albums: each book in the stand its own pages; one lies open at a time.

const SLIME = "X @sticker_fan2026";
const NOISE = "Instagram @noise.maker_01";

type Saved = {
  readonly albums: { id: string; cover: string; order: number }[];
  readonly pages: { id: string; albumId: string }[];
  readonly placements: { pageId: string; stickerId: string }[];
};

// what the database holds: the albums, and each page's album
function saved(page: Page): Promise<Saved> {
  return page.evaluate(async () => {
    const db: IDBDatabase = await new Promise((resolve, reject) => {
      const r = indexedDB.open("sticker-notes");
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    const all = <T>(store: string) =>
      new Promise<T[]>((resolve) => {
        const q = db.transaction(store).objectStore(store).getAll();
        q.onsuccess = () => resolve(q.result as T[]);
      });
    const out = {
      albums: await all<{ id: string; cover: string; order: number }>("albums"),
      pages: await all<{ id: string; albumId: string }>("pages"),
      placements: await all<{ pageId: string; stickerId: string }>("placements"),
    };
    db.close();
    return out;
  });
}

// the albums the pages are in, one entry per placement on a page
const albumsOfPlacements = (s: Saved) =>
  s.placements.map((p) => s.pages.find((q) => q.id === p.pageId)?.albumId);

type Thing = "album" | `spine:${number}` | "spine:new";
type Handle = { readonly where: (t: Thing) => { x: number; y: number } | null };

const where = (page: Page, thing: Thing) =>
  page.evaluate((t) => (window as unknown as { __room?: Handle }).__room?.where(t) ?? null, thing);

async function tap(page: Page, thing: Thing): Promise<void> {
  await expect.poll(() => where(page, thing), { timeout: 15_000 }).not.toBeNull();
  const at = await where(page, thing);
  if (!at) throw new Error(`no ${thing}`);
  await page.mouse.click(at.x, at.y);
}

async function openRoom(page: Page): Promise<void> {
  await page.goto("/?room");
  await expect(page.locator("[data-room-ready]")).toHaveCount(1);
  await expect.poll(() => where(page, "album"), { timeout: 15_000 }).not.toBeNull();
  await page.waitForTimeout(500);
}

async function comeClose(page: Page): Promise<void> {
  await tap(page, "album");
  await expect(page.locator('[data-room-zoom="close"]')).toHaveCount(1, { timeout: 10_000 });
}

async function goBack(page: Page): Promise<void> {
  await page.mouse.click(8, 8);
  await expect(page.locator('[data-room-zoom="desk"]')).toHaveCount(1, { timeout: 10_000 });
}

test("on the 3D desk each album in the stand keeps its own stickers", async ({ page }) => {
  test.setTimeout(90_000);
  await receive(page, "slime", SLIME);
  await receiveToPocket(page, "noise");
  await openRoom(page);
  // the open album's spine is out of the stand; the blank one after it begins a new album
  expect(await where(page, "spine:0")).toBeNull();
  await tap(page, "spine:new");
  await expect.poll(async () => (await saved(page)).albums.length).toBe(2);
  // the first album back in the stand, the new one lying open (once it has come out)
  await expect.poll(() => where(page, "spine:0"), { timeout: 10_000 }).not.toBeNull();
  await expect.poll(() => where(page, "spine:1")).toBeNull();
  await comeClose(page);
  await expect(page.getByRole("button", { name: SLIME, exact: true })).toHaveCount(0);
  await stickFromPocket(page, NOISE);
  await goBack(page);

  // the first album again: its sticker there, the other's not
  await tap(page, "spine:0");
  await expect.poll(() => where(page, "spine:1"), { timeout: 10_000 }).not.toBeNull();
  await comeClose(page);
  await expect(page.getByRole("button", { name: SLIME, exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: NOISE, exact: true })).toHaveCount(0);

  const s = await saved(page);
  const [first, second] = s.albums.toSorted((a, b) => a.order - b.order);
  expect(first?.cover).not.toBe(second?.cover);
  expect(albumsOfPlacements(s).toSorted()).toEqual([first?.id, second?.id].toSorted());
  // the album open is kept
  await page.reload();
  await expect(page.locator("[data-room-ready]")).toHaveCount(1);
  await expect.poll(() => where(page, "spine:1"), { timeout: 15_000 }).not.toBeNull();
  expect(await where(page, "spine:0")).toBeNull();
});

test("on the flat desk the page tag's spine changes albums and begins a new one", async ({
  page,
}) => {
  await receive(page, "slime", SLIME);
  const tag = page.locator("[data-cover]");
  const firstCover = await tag.getAttribute("data-cover");
  await page.getByRole("button", { name: "シール帳", exact: true }).click();
  await page.getByRole("button", { name: "新しいシール帳" }).click();
  await expect(page.getByRole("button", { name: SLIME, exact: true })).toHaveCount(0);
  await expect(tag).not.toHaveAttribute("data-cover", firstCover ?? "");
  // still the new one when come back to
  await page.reload();
  await expect(page.locator("[data-album]")).toHaveCount(1);
  await expect(page.getByRole("button", { name: SLIME, exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "シール帳", exact: true }).click();
  await expect(page.getByRole("button", { name: "シール帳 2" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.getByRole("button", { name: "シール帳 1" }).click();
  await expect(page.getByRole("button", { name: SLIME, exact: true })).toBeVisible();
  await expect(tag).toHaveAttribute("data-cover", firstCover ?? "");
});

test("a backup from before albums is restored into one album of its own", async ({ page }) => {
  await receive(page, "slime", SLIME);
  const decoded = decodeFragment(fragmentOf("noise"));
  if (!decoded.ok) throw new Error("no sticker");
  const body = encodeBody(decoded.sticker);
  const id = await stickerIdOf(body);
  const old = {
    format: "sticker-notes-backup",
    version: 2,
    stickers: [
      {
        id,
        body: Buffer.from(body).toString("base64"),
        origin: "received",
        receivedAt: "2026-11-20",
      },
    ],
    pages: [{ id: "old-page", order: 0 }],
    placements: [
      {
        id: "old-pl",
        pageId: "old-page",
        stickerId: id,
        x: 0.3,
        y: 0.4,
        scale: 2,
        rotation: 0,
        z: 1,
      },
    ],
  };
  await page.getByRole("button", { name: "メニュー" }).click();
  await page.getByLabel("復元").setInputFiles({
    name: "old.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(old)),
  });
  await expect(page.getByText("1枚を読み込んだ")).toBeVisible();
  const s = await saved(page);
  expect(s.albums).toHaveLength(2);
  const [mine, restored] = s.albums.toSorted((a, b) => a.order - b.order);
  expect(s.pages.find((p) => p.id === "old-page")?.albumId).toBe(restored?.id);
  expect(albumsOfPlacements(s).toSorted()).toEqual([mine?.id, restored?.id].toSorted());
  await page.keyboard.press("Escape");
  // the album open is still one's own; the restored one is the second on the stand
  await expect(page.getByRole("button", { name: SLIME, exact: true })).toBeVisible();
  await page.getByRole("button", { name: "シール帳", exact: true }).click();
  await page.getByRole("button", { name: "シール帳 2" }).click();
  await expect(page.getByRole("button", { name: NOISE, exact: true })).toBeVisible();
});

test("a database from before albums opens with its stickers in one album", async ({ page }) => {
  const decoded = decodeFragment(fragmentOf("slime"));
  if (!decoded.ok) throw new Error("no sticker");
  const body = Array.from(encodeBody(decoded.sticker));
  const id = await stickerIdOf(Uint8Array.from(body));
  // a page of the origin that does not open the database: the old one is laid down there first
  await page.goto("/room/manifest.json");
  await page.evaluate(
    async ([stickerId, bytes]) => {
      const db: IDBDatabase = await new Promise((resolve, reject) => {
        const r = indexedDB.open("sticker-notes", 2);
        r.onupgradeneeded = () => {
          const d = r.result;
          d.createObjectStore("stickers", { keyPath: "id" }).createIndex("byAdded", "addedSeq");
          d.createObjectStore("pages", { keyPath: "id" }).createIndex("byOrder", "order");
          const pl = d.createObjectStore("placements", { keyPath: "id" });
          pl.createIndex("byPage", "pageId");
          pl.createIndex("byStickerId", "stickerId", { unique: true });
          d.createObjectStore("settings", { keyPath: "key" });
        };
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      });
      const tx = db.transaction(["stickers", "pages", "placements"], "readwrite");
      tx.objectStore("stickers").put({
        id: stickerId,
        body: Uint8Array.from(bytes as number[]),
        origin: "received",
        receivedAt: "2026-11-20",
        addedSeq: 1,
      });
      tx.objectStore("pages").put({ id: "p-old", order: 0 });
      tx.objectStore("pages").put({ id: "p-old-2", order: 1 });
      tx.objectStore("placements").put({
        id: "pl-old",
        pageId: "p-old",
        stickerId,
        x: 0.3,
        y: 0.4,
        scale: 2,
        rotation: 0,
        z: 1,
      });
      await new Promise((resolve) => {
        tx.oncomplete = resolve;
      });
      db.close();
    },
    [id, body] as const,
  );
  await page.goto("/");
  await expect(page.getByRole("button", { name: SLIME, exact: true })).toBeVisible();
  const s = await saved(page);
  expect(s.albums).toHaveLength(1);
  const [only] = s.albums;
  expect(s.pages.map((p) => p.albumId)).toEqual([only?.id, only?.id]);
  expect(s.placements).toEqual([expect.objectContaining({ pageId: "p-old", stickerId: id })]);
});
