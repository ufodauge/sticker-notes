import type { Dispatch, DragEvent } from "react";
import type { Ready, StoredSticker } from "../../data/sticker-store.ts";
import { events } from "../../data/events.ts";
import type { AppAction, AppState } from "./app-state.ts";
import { putInDrawer } from "../things/drawer.ts";
import { giveBack } from "./give-back.ts";
import { givesBack } from "../tutorial/tutorial-store.ts";

// What the 2D desk and the 3D one do alike, from their toolbar and their album.

// in the pocket: received and not stuck anywhere yet, the latest first
export const pocketOf = (snap: Ready): readonly StoredSticker[] => {
  const placed = new Set(snap.placements.map((p) => p.stickerId));
  return snap.stickers.filter((s) => !placed.has(s.id)).toReversed();
};

export function openCreate(
  dispatch: Dispatch<AppAction>,
  stickers: readonly StoredSticker[],
  with_: { readonly file?: File; readonly returnTo?: string } = {},
): void {
  events.emit({ type: "create.opened" });
  // made just after one came, it is given back to that one (in the tutorial, to the sticker
  // that brought the person)
  const back = givesBack() ? stickers.find((s) => s.origin === "received")?.id : undefined;
  const returnTo = with_.returnTo ?? giveBack.get() ?? back;
  dispatch({
    type: "open",
    overlay: { kind: "create", ...with_, ...(returnTo ? { returnTo } : {}) },
  });
}

// a sticker thrown away has peeled off: into the drawer
export function finishLeaving(app: AppState, dispatch: Dispatch<AppAction>): void {
  const leaving = app.leaving;
  dispatch({ type: "left" });
  if (leaving) void putInDrawer(leaving.stickerId);
}

const hasImage = (dt: DataTransfer) =>
  Array.from(dt.items).some(
    (i) => i.kind === "file" && (i.type === "" || i.type.startsWith("image/")),
  );

// a picture dropped on the desk: made into a sticker
export const imageDrop = (setDropping: (on: boolean) => void, onFile: (file: File) => void) => ({
  onDragOver: (e: DragEvent<HTMLElement>) => {
    if (!hasImage(e.dataTransfer)) return;
    e.preventDefault();
    setDropping(true);
  },
  onDragLeave: (e: DragEvent<HTMLElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropping(false);
  },
  onDrop: (e: DragEvent<HTMLElement>) => {
    setDropping(false);
    const file = Array.from(e.dataTransfer.files).find((f) => f.type.startsWith("image/"));
    if (!file) return;
    e.preventDefault();
    onFile(file);
  },
});
