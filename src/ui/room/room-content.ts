import { ALBUM_COVERS, sortedPages } from "../../core/album.ts";
import { SURFACES } from "../../core/surface.ts";
import type { Ready } from "../../data/sticker-store.ts";
import { spreadsOf } from "../album/book.ts";
import type { FaceArt } from "../album/page-paint.ts";
import { pocketOf } from "../app/desk-actions.ts";
import type { RoomContent } from "./room-things.ts";

// What the desk shows of the album's data: the albums in the stand, the open one's spread lying
// open, the drawer, the pocket (as the 2D pocket has it).

export function contentOf(snap: Ready, spread: number): RoomContent {
  const open = spreadsOf(sortedPages(snap.pages))[spread];
  const stickers = new Map(snap.stickers.map((s) => [s.id, s.sticker]));
  const half = (h: 0 | 1): FaceArt =>
    open?.kind === "page"
      ? {
          kind: "page",
          half: h,
          placements: snap.placements.filter((p) => p.pageId === open.page.id),
          stickers,
        }
      : { kind: "blank" };
  const desk = snap.placements.flatMap((p) => {
    const sticker = stickers.get(p.stickerId);
    return p.pageId === SURFACES.desk.id && sticker ? [{ ...p, sticker }] : [];
  });
  return {
    albums: snap.albums.map((a) => ({ id: a.id, cover: ALBUM_COVERS[a.cover] })),
    open: snap.album.id,
    left: half(0),
    right: half(1),
    drawer: snap.drawer,
    pocket: pocketOf(snap),
    desk,
  };
}
