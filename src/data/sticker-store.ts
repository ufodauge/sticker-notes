import * as v from "valibot";
import {
  applyChange,
  autoPlace,
  bringToFront,
  currentAlbum,
  newAlbum,
  nextPageOrder,
  sortedAlbums,
  topZ,
  type Album,
  type Page,
  type Placement,
  type PlacementChange,
} from "../core/album.ts";
import { parseBackup, planMerge, serializeBackup, type BackupError } from "../core/backup.ts";
import { decodeBody, encodeBody, stickerIdOf, type Sticker } from "../core/payload.ts";
import {
  addAlbum,
  addToPocket,
  applyMerge,
  openStickerDb,
  deleteEmptyPage,
  forgetPlacements,
  fromDrawer,
  toDrawer,
  readAll,
  savePlacement,
  todayLocal,
  type AddResult,
  type StickerOrigin,
  type StickerRecord,
} from "./db.ts";
import { events } from "./events.ts";
import { requestPersist } from "./platform.ts";
import { SETTINGS, type SettingKey, type SettingValue } from "./settings.ts";
import { isSurface } from "../core/surface.ts";

export type { AddResult };

export type StoredSticker = StickerRecord & { readonly sticker: Sticker };

export type StoreSnapshot =
  | { readonly status: "loading" }
  | {
      readonly status: "ready";
      // the album's: on its pages, the desk, or in the pocket
      readonly stickers: readonly StoredSticker[];
      // put away in the desk's drawer
      readonly drawer: readonly StoredSticker[];
      // the albums in the stand, in order, and the one lying open
      readonly albums: readonly Album[];
      readonly album: Album;
      // the open album's pages (`allPages`: every album's)
      readonly pages: readonly Page[];
      readonly allPages: readonly Page[];
      // everywhere: every album's pages and the desk
      readonly placements: readonly Placement[];
    }
  | { readonly status: "error" };

export type Ready = Extract<StoreSnapshot, { status: "ready" }>;
type Listener = () => void;

const state: {
  snapshot: StoreSnapshot;
  listeners: Set<Listener>;
  started: boolean;
  // the album chosen to lie open (read from the settings once)
  chosen: string | null | undefined;
} = {
  snapshot: { status: "loading" },
  listeners: new Set(),
  started: false,
  chosen: undefined,
};

// the snapshot with the open album's pages picked out
function opened(base: Omit<Ready, "album" | "pages">, chosen: string | null): Ready | undefined {
  const album = currentAlbum(base.albums, chosen);
  if (!album) return undefined;
  const pages = base.allPages.filter((p) => p.albumId === album.id);
  return { ...base, album, pages };
}

// a page made in the open album
const withPage = (snap: Ready, page: Page | undefined): Ready =>
  page ? { ...snap, pages: [...snap.pages, page], allPages: [...snap.allPages, page] } : snap;

const dbPromise = (() => {
  const cache: { p?: ReturnType<typeof openStickerDb> } = {};
  return () => (cache.p ??= openStickerDb());
})();

function publish(next: StoreSnapshot): void {
  state.snapshot = next;
  state.listeners.forEach((l) => l());
}

async function refresh(): Promise<void> {
  try {
    const db = await dbPromise();
    state.chosen ??= await settings.get("album");
    const read = await readAll(db);
    // there is always an album to open (the database starts with one; this is in case)
    const first = read.albums.length === 0 ? newAlbum([], crypto.randomUUID(), todayLocal()) : null;
    if (first) await addAlbum(db, first);
    const all = first ? { ...read, albums: [first] } : read;
    const decoded = all.stickers.flatMap((r) => {
      const d = decodeBody(r.body);
      return d.ok ? [{ ...r, sticker: d.sticker }] : [];
    });
    const stickers = decoded.filter((s) => !s.drawer);
    const drawer = decoded.filter((s) => s.drawer);
    // a sticker placed somewhere that is no more (a page or surface gone) is back in the pocket
    const pageIds = new Set(all.pages.map((p) => p.id));
    const lost = all.placements.filter((p) => !pageIds.has(p.pageId) && !isSurface(p.pageId));
    const placements = all.placements.filter((p) => !lost.includes(p));
    const snap = opened(
      {
        status: "ready",
        stickers,
        drawer,
        albums: sortedAlbums(all.albums),
        allPages: all.pages,
        placements,
      },
      state.chosen,
    );
    publish(snap ?? { status: "error" });
    if (lost.length > 0)
      await forgetPlacements(
        db,
        lost.map((p) => p.id),
      );
  } catch {
    publish({ status: "error" });
  }
}

const ready = (): Ready | undefined =>
  state.snapshot.status === "ready" ? state.snapshot : undefined;

export type ImportResult =
  | { readonly ok: true; readonly stickers: number; readonly skipped: number }
  | { readonly ok: false; readonly reason: BackupError };

export const stickerStore = {
  subscribe: (listener: Listener): (() => void) => {
    state.listeners.add(listener);
    if (!state.started) {
      state.started = true;
      void refresh();
    }
    return () => state.listeners.delete(listener);
  },
  getSnapshot: (): StoreSnapshot => state.snapshot,

  add: async (id: string, body: Uint8Array, origin: StickerOrigin): Promise<AddResult> => {
    const result = await addToPocket(await dbPromise(), {
      id,
      body,
      origin,
      receivedAt: todayLocal(),
    });
    await refresh();
    if (result.kind === "added") void requestPersist().catch(() => undefined);
    return result;
  },

  // The stickers the album starts with, stuck one after another on its first page.
  // by page: the first page's stickers, then a new page's (each on its left half, where a phone
  // looks first)
  // (into the first album: it is opened first)
  seedSamples: async (pages: readonly (readonly Sticker[])[]): Promise<void> => {
    const first = ready()?.albums[0];
    if (first) await stickerStore.openAlbum(first.id);
    for (const [i, samples] of pages.entries()) {
      const pageId = crypto.randomUUID();
      for (const [j, sticker] of samples.entries()) {
        const body = encodeBody(sticker);
        const id = await stickerIdOf(body);
        await stickerStore.add(id, body, "sample");
        await stickerStore.place(
          id,
          i === 0 ? { near: undefined } : { pageId, change: { x: 0.25, y: 0.3 + j * 0.2 } },
        );
      }
    }
  },

  // the tutorial's friend's sticker into the pocket, received (it names no one); its ID
  pocketFromFriend: async (sticker: Sticker): Promise<string> => {
    const body = encodeBody(sticker);
    const id = await stickerIdOf(body);
    await stickerStore.add(id, body, "received");
    return id;
  },

  // Out of the pocket and onto a page: at a point on a page (a page that does not exist yet is
  // made), or, without a point, in the first free slot of the page it is near.
  place: async (
    stickerId: string,
    at:
      | { readonly pageId: string; readonly change: PlacementChange }
      | { readonly near: string | undefined },
  ): Promise<void> => {
    const snap = ready();
    if (!snap || snap.placements.some((p) => p.stickerId === stickerId)) return;
    const ids = { page: crypto.randomUUID(), placement: crypto.randomUUID(), album: snap.album.id };
    const auto = autoPlace(
      snap.pages,
      snap.placements,
      stickerId,
      ids,
      "near" in at ? at.near : at.pageId,
    );
    const atPoint = (pageId: string, change: PlacementChange) => {
      // a surface off the album (the desk) is no page: none is made for it
      const existing = isSurface(pageId) ? pageId : snap.pages.find((p) => p.id === pageId)?.id;
      const target = existing ?? ids.page;
      return {
        placement: {
          ...applyChange(auto.placement, change),
          pageId: target,
          z: topZ(snap.placements, target) + 1,
        },
        newPage: existing
          ? undefined
          : { id: ids.page, order: nextPageOrder(snap.pages), albumId: ids.album },
      };
    };
    const { placement, newPage } =
      "near" in at
        ? { placement: auto.placement, newPage: auto.newPage ?? undefined }
        : atPoint(at.pageId, at.change);
    publish({ ...withPage(snap, newPage), placements: [...snap.placements, placement] });
    events.emit({ type: "sticker.placed", stickerId });
    await savePlacement(await dbPromise(), placement, newPage);
  },

  // thrown off the album: into the drawer, to be taken out again if wanted
  toDrawer: async (stickerId: string): Promise<boolean> => {
    const done = await toDrawer(await dbPromise(), stickerId);
    await refresh();
    return done;
  },
  fromDrawer: async (stickerId: string): Promise<void> => {
    await fromDrawer(await dbPromise(), stickerId);
    await refresh();
  },

  update: async (
    placementId: string,
    change: PlacementChange & { readonly front?: boolean },
  ): Promise<void> => {
    const snap = ready();
    const current = snap?.placements.find((p) => p.id === placementId);
    if (!snap || !current) return;
    const changed = applyChange(current, change);
    const next = change.front ? bringToFront(snap.placements, changed) : changed;
    publish({ ...snap, placements: snap.placements.map((p) => (p.id === placementId ? next : p)) });
    await (await dbPromise()).put("placements", next);
  },

  moveTo: async (
    placementId: string,
    pageId: string | null,
    change: PlacementChange,
  ): Promise<void> => {
    const snap = ready();
    const current = snap?.placements.find((p) => p.id === placementId);
    if (!snap || !current) return;
    const newPage =
      pageId === null
        ? { id: crypto.randomUUID(), order: nextPageOrder(snap.pages), albumId: snap.album.id }
        : undefined;
    const target = newPage?.id ?? pageId ?? current.pageId;
    const next = {
      ...applyChange(current, change),
      pageId: target,
      z: topZ(snap.placements, target) + 1,
    };
    publish({
      ...withPage(snap, newPage),
      placements: snap.placements.map((p) => (p.id === placementId ? next : p)),
    });
    events.emit({ type: "sticker.placed", stickerId: current.stickerId });
    await savePlacement(await dbPromise(), next, newPage);
  },

  // Off the page and back into the pocket.
  unplace: async (placementId: string): Promise<void> => {
    const snap = ready();
    if (!snap) return;
    const gone = snap.placements.find((p) => p.id === placementId);
    publish({ ...snap, placements: snap.placements.filter((p) => p.id !== placementId) });
    if (gone) events.emit({ type: "sticker.pocketed", stickerId: gone.stickerId });
    await (await dbPromise()).delete("placements", placementId);
  },

  deletePage: async (pageId: string): Promise<void> => {
    if (await deleteEmptyPage(await dbPromise(), pageId)) await refresh();
  },

  // Another album out of the stand, laid open on the desk (the open one goes back).
  openAlbum: async (albumId: string): Promise<void> => {
    const snap = ready();
    if (!snap || snap.album.id === albumId) return;
    const next = opened(snap, albumId);
    if (next?.album.id !== albumId) return;
    state.chosen = albumId;
    publish(next);
    events.emit({ type: "album.opened", albumId });
    await settings.set("album", albumId);
  },

  // A new album (empty) after the others, opened at once; none once the stand is full.
  addAlbum: async (): Promise<void> => {
    const snap = ready();
    const album = snap ? newAlbum(snap.albums, crypto.randomUUID(), todayLocal()) : null;
    if (!snap || !album) return;
    publish({ ...snap, albums: [...snap.albums, album] });
    events.emit({ type: "album.added", albumId: album.id });
    await addAlbum(await dbPromise(), album);
    await stickerStore.openAlbum(album.id);
  },

  exportBackup: async (): Promise<string> =>
    serializeBackup(await readAll(await dbPromise()), new Date()),

  importBackup: async (text: string): Promise<ImportResult> => {
    const parsed = await parseBackup(text);
    if (!parsed.ok) return parsed;
    const db = await dbPromise();
    const plan = planMerge(await readAll(db), parsed.data, {
      id: crypto.randomUUID(),
      created: todayLocal(),
    });
    await applyMerge(db, plan);
    await refresh();
    return { ok: true, stickers: plan.stickers.length, skipped: parsed.skipped };
  },
};

export const settings = {
  get: async <K extends SettingKey>(key: K): Promise<SettingValue<K> | null> => {
    const raw = (await (await dbPromise()).get("settings", key))?.value;
    const r = v.safeParse(SETTINGS[key], raw);
    return r.success ? (r.output as SettingValue<K>) : null;
  },
  // resolves once the write is committed (not just requested), so a reload right after keeps it
  set: async <K extends SettingKey>(key: K, value: SettingValue<K>): Promise<void> => {
    const tx = (await dbPromise()).transaction("settings", "readwrite");
    await Promise.all([tx.store.put({ key, value }), tx.done]);
  },
};
