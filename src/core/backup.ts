import * as v from "valibot";
import {
  ALBUM_LIMIT,
  AlbumSchema,
  LocalDateSchema,
  nextCover,
  PlacementSchema,
  sortedAlbums,
  sortedPages,
  type Album,
  type Page,
  type Placement,
} from "./album.ts";
import { decodeBody, stickerIdOf } from "./payload.ts";
import { hasRoom, surfaceOf } from "./surface.ts";

const BACKUP_FORMAT = "sticker-notes-backup";
// 3: albums (each page an album's). 2 and 1 had one album, unnamed: still read
const BACKUP_VERSION = 3;
const MAX_BACKUP_BYTES = 20 * 1024 * 1024;

// sample: one of the stickers the album starts with, to learn on (no one gave it)
const StickerOriginSchema = v.picklist(["mine", "received", "sample"]);
export type StickerOrigin = v.InferOutput<typeof StickerOriginSchema>;

export type BackupSticker = {
  readonly id: string;
  readonly body: Uint8Array;
  readonly origin: StickerOrigin;
  // the day it came into this album: received, or (for one's own) made
  readonly receivedAt: string | null;
  // put away in the desk's drawer (thrown off the album, kept to take out again)
  readonly drawer?: true;
};

// What a backup holds. A page read from a file may name no album the file has (`albumId` "":
// a file from before albums): it is put into an album when merged (planMerge).
export type BackupData = {
  readonly stickers: readonly BackupSticker[];
  readonly albums: readonly Album[];
  readonly pages: readonly Page[];
  readonly placements: readonly Placement[];
};

const toBase64 = (b: Uint8Array) => btoa(Array.from(b, (x) => String.fromCharCode(x)).join(""));
const fromBase64 = (s: string): Uint8Array | undefined => {
  try {
    return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  } catch {
    return undefined;
  }
};

const HeaderSchema = v.object({
  format: v.literal(BACKUP_FORMAT),
  version: v.pipe(v.number(), v.integer(), v.minValue(1)),
});

const FileSchema = v.object({
  stickers: v.optional(v.array(v.unknown()), []),
  albums: v.optional(v.array(v.unknown()), []),
  pages: v.optional(v.array(v.unknown()), []),
  placements: v.optional(v.array(v.unknown()), []),
});

const StickerEntrySchema = v.object({
  id: v.string(),
  body: v.string(),
  origin: StickerOriginSchema,
  receivedAt: v.nullish(v.string()),
  drawer: v.optional(v.literal(true)),
});

// a page as a file has it (before albums, without one)
const PageEntrySchema = v.object({
  id: v.pipe(v.string(), v.minLength(1)),
  order: v.pipe(v.number(), v.finite()),
  albumId: v.optional(v.string()),
});

export function serializeBackup(data: BackupData, exportedAt: Date): string {
  return JSON.stringify({
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: exportedAt.toISOString(),
    stickers: data.stickers.map((s) => ({
      id: s.id,
      body: toBase64(s.body),
      origin: s.origin,
      receivedAt: s.receivedAt,
      ...(s.drawer ? { drawer: true } : {}),
    })),
    albums: data.albums.map((a) => ({
      id: a.id,
      cover: a.cover,
      order: a.order,
      created: a.created,
    })),
    pages: data.pages.map((p) => ({ id: p.id, order: p.order, albumId: p.albumId })),
    placements: data.placements,
  });
}

export type BackupError = "not-json" | "not-backup" | "newer-version" | "too-large";

export type ParseResult =
  | { readonly ok: true; readonly data: BackupData; readonly skipped: number }
  | { readonly ok: false; readonly reason: BackupError };

async function checkSticker(raw: unknown): Promise<BackupSticker | undefined> {
  const entry = v.safeParse(StickerEntrySchema, raw);
  if (!entry.success) return undefined;
  const s = entry.output;
  const body = fromBase64(s.body);
  if (!body || !decodeBody(body).ok) return undefined;
  const id = await stickerIdOf(body);
  if (s.id !== id) return undefined;
  const receivedAt = v.is(LocalDateSchema, s.receivedAt) ? s.receivedAt : null;
  return { id, body, origin: s.origin, receivedAt, ...(s.drawer ? { drawer: true as const } : {}) };
}

export async function parseBackup(text: string): Promise<ParseResult> {
  if (text.length > MAX_BACKUP_BYTES) return { ok: false, reason: "too-large" };
  const json = (() => {
    try {
      return JSON.parse(text) as unknown;
    } catch {
      return undefined;
    }
  })();
  if (json === undefined) return { ok: false, reason: "not-json" };
  const header = v.safeParse(HeaderSchema, json);
  if (!header.success) return { ok: false, reason: "not-backup" };
  if (header.output.version > BACKUP_VERSION) return { ok: false, reason: "newer-version" };
  const file = v.parse(FileSchema, json);

  const checked = await Promise.all(file.stickers.map(checkSticker));
  const seen = new Set<string>();
  const stickers = checked.filter((s): s is BackupSticker => {
    if (!s || seen.has(s.id)) return false;
    seen.add(s.id);
    return true;
  });
  const albumIds = new Set<string>();
  const albums = file.albums.flatMap((a) => {
    const r = v.safeParse(AlbumSchema, a);
    if (!r.success || albumIds.has(r.output.id)) return [];
    albumIds.add(r.output.id);
    return [r.output];
  });
  const pages = file.pages.flatMap((p) => {
    const r = v.safeParse(PageEntrySchema, p);
    if (!r.success) return [];
    // an album the file does not have (or none: a file from before albums): "" for now
    const albumId = albumIds.has(r.output.albumId ?? "") ? (r.output.albumId ?? "") : "";
    return [{ id: r.output.id, order: r.output.order, albumId }];
  });
  const pageIds = new Set(pages.map((p) => p.id));
  const placedStickers = new Set<string>();
  const placements = file.placements.reduce<Placement[]>((kept, raw) => {
    const r = v.safeParse(PlacementSchema, raw);
    if (!r.success) return kept;
    const p = r.output;
    const surface = surfaceOf(p.pageId);
    const where = surface ? hasRoom(surface, kept) : pageIds.has(p.pageId);
    if (!where || !seen.has(p.stickerId) || placedStickers.has(p.stickerId)) return kept;
    placedStickers.add(p.stickerId);
    return [...kept, p];
  }, []);
  const skipped =
    file.stickers.length -
    stickers.length +
    (file.albums.length - albums.length) +
    (file.pages.length - pages.length) +
    (file.placements.length - placements.length);
  return { ok: true, data: { stickers, albums, pages, placements }, skipped };
}

export type MergePlan = {
  readonly stickers: readonly BackupSticker[];
  // new albums, and ours given a file's cover (see below)
  readonly albums: readonly Album[];
  readonly pages: readonly Page[];
  readonly placements: readonly Placement[];
};

// A merge never takes anything away. The file's albums that are new here are added after ours,
// each with its pages; the pages of a file from before albums arrive as one album of their own.
// On a blank start (one album, no pages yet: a new device) the first of them goes into that
// album instead of standing beside an empty one. Past the stand's limit, the rest go into the
// last album there is room for. `fresh`: the ID and day for the album a file from before albums
// needs.
export function planMerge(
  current: BackupData,
  incoming: BackupData,
  fresh: { readonly id: string; readonly created: string },
): MergePlan {
  const haveSticker = new Set(current.stickers.map((s) => s.id));
  const havePage = new Set(current.pages.map((p) => p.id));
  const havePlacement = new Set(current.placements.map((p) => p.id));
  const haveAlbum = new Set(current.albums.map((a) => a.id));
  const placed = new Set(current.placements.map((p) => p.stickerId));
  const fileAlbums = new Set(incoming.albums.map((a) => a.id));
  // the file's album a page is in ("" ones: the one made for them)
  const keyOf = (p: Page) => (fileAlbums.has(p.albumId) ? p.albumId : fresh.id);
  const newPages = sortedPages(incoming.pages.filter((p) => !havePage.has(p.id)));
  const unfiled = newPages.some((p) => keyOf(p) === fresh.id);
  const arriving: readonly Album[] = [
    ...sortedAlbums(incoming.albums).filter((a) => !haveAlbum.has(a.id)),
    ...(unfiled
      ? [{ id: fresh.id, cover: nextCover(current.albums), order: 0, created: fresh.created }]
      : []),
  ];
  const ours = sortedAlbums(current.albums);
  const blank = ours.length === 1 && current.pages.length === 0 ? ours[0] : undefined;
  const room = ALBUM_LIMIT - ours.length;
  const baseOrder = ours.reduce((o, a) => Math.max(o, a.order), -1) + 1;
  // where each arriving album goes: into the blank one, added, or (no room) into the last
  const placedAlbums = arriving.reduce<{
    readonly target: ReadonlyMap<string, string>;
    readonly added: readonly Album[];
    readonly last: string | undefined;
  }>(
    (acc, a, i) => {
      if (i === 0 && blank) {
        // the blank album takes the file's cover (one made for old pages keeps its own)
        const cover = a.id === fresh.id ? blank.cover : a.cover;
        return {
          target: new Map(acc.target).set(a.id, blank.id),
          added: cover === blank.cover ? acc.added : [...acc.added, { ...blank, cover }],
          last: blank.id,
        };
      }
      const count = acc.added.filter((x) => !haveAlbum.has(x.id)).length;
      if (count >= room) {
        return { ...acc, target: new Map(acc.target).set(a.id, acc.last ?? a.id) };
      }
      const album = {
        ...a,
        order: baseOrder + count,
        cover: a.id === fresh.id ? nextCover([...ours, ...acc.added]) : a.cover,
      };
      return {
        target: new Map(acc.target).set(a.id, a.id),
        added: [...acc.added, album],
        last: a.id,
      };
    },
    { target: new Map(), added: [], last: ours.at(-1)?.id },
  );
  const targetOf = (p: Page) => placedAlbums.target.get(keyOf(p)) ?? keyOf(p);
  // each album's new pages after its own, in the file's order
  const pages = newPages.reduce<Page[]>((kept, p) => {
    const albumId = targetOf(p);
    const inAlbum = [...current.pages, ...kept].filter((q) => q.albumId === albumId);
    const order = inAlbum.reduce((o, q) => Math.max(o, q.order), -1) + 1;
    return [...kept, { id: p.id, order, albumId }];
  }, []);
  const targetPages = new Set([...havePage, ...pages.map((p) => p.id)]);
  // onto a surface only while it has room, counting what is on it already
  const placements = incoming.placements.reduce<Placement[]>((kept, p) => {
    if (placed.has(p.stickerId) || havePlacement.has(p.id)) return kept;
    const surface = surfaceOf(p.pageId);
    const fits = surface
      ? hasRoom(surface, [...current.placements, ...kept])
      : targetPages.has(p.pageId);
    return fits ? [...kept, p] : kept;
  }, []);
  return {
    stickers: incoming.stickers.filter((s) => !haveSticker.has(s.id)),
    albums: placedAlbums.added,
    pages,
    placements,
  };
}
