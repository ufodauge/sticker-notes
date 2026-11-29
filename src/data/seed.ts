import { encodeBody, stickerIdOf, type Sticker } from "../core/payload.ts";
import { stickerStore } from "./sticker-store.ts";

// The tutorial's stickers, put into the album through the store as anyone's would be.

// The stickers the album starts with, stuck one after another on its first page.
// by page: the first page's stickers, then a new page's (each on its left half, where a phone
// looks first)
// (into the first album: it is opened first)
export async function seedSamples(pages: readonly (readonly Sticker[])[]): Promise<void> {
  const snap = stickerStore.getSnapshot();
  const first = snap.status === "ready" ? snap.albums[0] : undefined;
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
}

// the tutorial's friend's sticker into the pocket, received (it names no one); its ID
export async function pocketFromFriend(sticker: Sticker): Promise<string> {
  const body = encodeBody(sticker);
  const id = await stickerIdOf(body);
  await stickerStore.add(id, body, "received");
  return id;
}
