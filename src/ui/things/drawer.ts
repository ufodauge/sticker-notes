import { events } from "../../data/events.ts";
import { stickerStore } from "../../data/sticker-store.ts";
import { feedback } from "../shared/feedback.ts";
import { t } from "../shared/messages.ts";

// Thrown off the album, a sticker goes into the desk's drawer (Drawer.tsx): kept, to be
// taken out again. Nothing to undo, then: what is thrown away is not gone.
export async function putInDrawer(stickerId: string): Promise<void> {
  if (await stickerStore.toDrawer(stickerId)) {
    events.emit({ type: "sticker.landed", stickerId, how: "drawer" });
    feedback.toast({ text: t.feedback.discarded });
  }
}

// Out of the drawer, into the pocket.
export async function takeOut(stickerId: string): Promise<void> {
  await stickerStore.fromDrawer(stickerId);
  events.emit({ type: "sticker.landed", stickerId, how: "pocket" });
}
