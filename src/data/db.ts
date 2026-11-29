import {
  openDB,
  type DBSchema,
  type IDBPDatabase,
  type IDBPTransaction,
  type StoreNames,
} from "idb";
import { intoFirstAlbum, type Album, type Page, type Placement } from "../core/album.ts";
import type { BackupSticker, MergePlan, StickerOrigin } from "../core/backup.ts";

export type { StickerOrigin };

export type StickerRecord = BackupSticker & {
  readonly addedSeq: number;
};

type SettingRecord = { readonly key: string; readonly value: unknown };

interface StickerDb extends DBSchema {
  stickers: { key: string; value: StickerRecord; indexes: { byAdded: number } };
  albums: { key: string; value: Album; indexes: { byOrder: number } };
  pages: { key: string; value: Page; indexes: { byOrder: number; byAlbum: string } };
  placements: {
    key: string;
    value: Placement;
    indexes: { byPage: string; byStickerId: string };
  };
  settings: { key: string; value: SettingRecord };
}

export type Db = IDBPDatabase<StickerDb>;

const DB_NAME = "sticker-notes";
// 3: albums (each page an album's)
const DB_VERSION = 3;
const ALBUM = ["stickers", "albums", "pages", "placements"] as const;

type Upgrade = IDBPTransaction<StickerDb, StoreNames<StickerDb>[], "versionchange">;

// Albums came in version 3: one album is made, and every page there was goes into it (a new
// database starts with that one album, empty).
async function fileIntoFirstAlbum(tx: Upgrade): Promise<void> {
  const pages = tx.objectStore("pages");
  const before = await pages.getAll();
  const first = intoFirstAlbum(before, crypto.randomUUID(), todayLocal());
  await Promise.all([
    tx.objectStore("albums").add(first.album),
    ...first.pages.map((p) => pages.put(p)),
  ]);
}

// the one connection to the database (the stickers and the settings), opened when first asked for
export const stickerDb = (() => {
  const cache: { p?: Promise<Db> } = {};
  return () => (cache.p ??= openStickerDb());
})();

function openStickerDb(): Promise<Db> {
  return openDB<StickerDb>(DB_NAME, DB_VERSION, {
    upgrade(db, oldVersion, _newVersion, tx) {
      if (oldVersion < 1) {
        const stickers = db.createObjectStore("stickers", { keyPath: "id" });
        stickers.createIndex("byAdded", "addedSeq");
        const pages = db.createObjectStore("pages", { keyPath: "id" });
        pages.createIndex("byOrder", "order");
        const placements = db.createObjectStore("placements", { keyPath: "id" });
        placements.createIndex("byPage", "pageId");
        placements.createIndex("byStickerId", "stickerId", { unique: true });
        db.createObjectStore("settings", { keyPath: "key" });
      }
      if (oldVersion < 3) {
        db.createObjectStore("albums", { keyPath: "id" }).createIndex("byOrder", "order");
        tx.objectStore("pages").createIndex("byAlbum", "albumId");
        void fileIntoFirstAlbum(tx);
      }
    },
  });
}

export async function addAlbum(db: Db, album: Album): Promise<void> {
  await db.add("albums", album);
}

export type AddResult =
  | { readonly kind: "added" }
  | { readonly kind: "duplicate"; readonly placement: Placement | undefined };

// A new sticker goes into the pocket: it has no placement until the person sticks it on a page.
export async function addToPocket(db: Db, rec: BackupSticker): Promise<AddResult> {
  const tx = db.transaction(ALBUM, "readwrite");
  const stickers = tx.objectStore("stickers");
  const known = await stickers.get(rec.id);
  // one in the drawer, come again: out of the drawer, into the pocket as new
  if (known?.drawer) {
    const { drawer: _, ...rest } = known;
    await stickers.put(rest);
    await tx.done;
    return { kind: "added" };
  }
  if (known) {
    const placement = await tx.objectStore("placements").index("byStickerId").get(rec.id);
    await tx.done;
    return { kind: "duplicate", placement };
  }
  const last = await stickers.index("byAdded").openCursor(null, "prev");
  await stickers.add({ ...rec, addedSeq: (last?.value.addedSeq ?? 0) + 1 });
  await tx.done;
  return { kind: "added" };
}

// Thrown off the album: into the desk's drawer, kept, with its placement gone (pages stay,
// even left empty: the person decides about pages, see deleteEmptyPage).
export async function toDrawer(db: Db, stickerId: string): Promise<boolean> {
  const tx = db.transaction(ALBUM, "readwrite");
  const sticker = await tx.objectStore("stickers").get(stickerId);
  if (!sticker) {
    await tx.done;
    return false;
  }
  const placement = await tx.objectStore("placements").index("byStickerId").get(stickerId);
  await tx.objectStore("stickers").put({ ...sticker, drawer: true });
  if (placement) await tx.objectStore("placements").delete(placement.id);
  await tx.done;
  return true;
}

// Taken out of the drawer: back in the pocket.
export async function fromDrawer(db: Db, stickerId: string): Promise<void> {
  const tx = db.transaction(["stickers"], "readwrite");
  const sticker = await tx.objectStore("stickers").get(stickerId);
  if (sticker?.drawer) {
    const { drawer: _, ...rest } = sticker;
    await tx.objectStore("stickers").put(rest);
  }
  await tx.done;
}

export async function savePlacement(db: Db, placement: Placement, newPage?: Page): Promise<void> {
  const tx = db.transaction(["pages", "placements"], "readwrite");
  await Promise.all([
    newPage ? tx.objectStore("pages").add(newPage) : undefined,
    tx.objectStore("placements").put(placement),
  ]);
  await tx.done;
}

// an empty page goes, unless it is the last of its album
export async function deleteEmptyPage(db: Db, pageId: string): Promise<boolean> {
  const tx = db.transaction(["pages", "placements"], "readwrite");
  const [onPage, page] = await Promise.all([
    tx.objectStore("placements").index("byPage").count(pageId),
    tx.objectStore("pages").get(pageId),
  ]);
  const inAlbum = page ? await tx.objectStore("pages").index("byAlbum").count(page.albumId) : 0;
  const ok = onPage === 0 && inAlbum > 1;
  if (ok) await tx.objectStore("pages").delete(pageId);
  await tx.done;
  return ok;
}

export type AllData = {
  readonly stickers: readonly StickerRecord[];
  readonly albums: readonly Album[];
  readonly pages: readonly Page[];
  readonly placements: readonly Placement[];
};

export async function forgetPlacements(db: Db, ids: readonly string[]): Promise<void> {
  const tx = db.transaction("placements", "readwrite");
  await Promise.all([...ids.map((id) => tx.store.delete(id)), tx.done]);
}

export async function readAll(db: Db): Promise<AllData> {
  const tx = db.transaction(ALBUM, "readonly");
  const [stickers, albums, pages, placements] = await Promise.all([
    tx.objectStore("stickers").index("byAdded").getAll(),
    tx.objectStore("albums").index("byOrder").getAll(),
    tx.objectStore("pages").index("byOrder").getAll(),
    tx.objectStore("placements").getAll(),
  ]);
  await tx.done;
  return { stickers, albums, pages, placements };
}

export async function applyMerge(db: Db, plan: MergePlan): Promise<void> {
  const tx = db.transaction(ALBUM, "readwrite");
  const stickers = tx.objectStore("stickers");
  const last = await stickers.index("byAdded").openCursor(null, "prev");
  const base = last?.value.addedSeq ?? 0;
  await Promise.all([
    ...plan.stickers.map((s, i) => stickers.put({ ...s, addedSeq: base + i + 1 })),
    ...plan.albums.map((a) => tx.objectStore("albums").put(a)),
    ...plan.pages.map((p) => tx.objectStore("pages").put(p)),
    ...plan.placements.map((p) => tx.objectStore("placements").put(p)),
  ]);
  await tx.done;
}

export function todayLocal(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}
