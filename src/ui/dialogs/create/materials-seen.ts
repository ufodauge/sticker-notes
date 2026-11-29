import { MATERIAL_KINDS, MATERIALS, type MaterialKind } from "../../../core/material.ts";
import { peopleOf } from "../../../core/people.ts";
import { settings } from "../../../data/settings.ts";
import { stickerStore } from "../../../data/sticker-store.ts";
import { debug } from "../../debug/debug.ts";
import { createStore } from "../../shared/store.ts";

// Which materials the maker has already met in the picker. One that has opened up since (more
// people exchanged with) is new: the create button shows a dot, and in the picker it arrives
// with a little fanfare until a sticker has been made.

const STARTING: readonly MaterialKind[] = MATERIAL_KINDS.filter((k) => MATERIALS[k].people === 0);

const store = createStore(STARTING);

void settings
  .get("materialsSeen")
  .then((saved) => {
    if (saved) store.set([...new Set([...STARTING, ...saved])]);
  })
  .catch(() => {});

export function availableMaterials(): readonly MaterialKind[] {
  if (debug.get().unlockAll) return MATERIAL_KINDS;
  const snap = stickerStore.getSnapshot();
  const people = snap.status === "ready" ? peopleOf(snap.stickers).length : 0;
  return MATERIAL_KINDS.filter((k) => people >= MATERIALS[k].people);
}

export const materialsSeen = {
  subscribe: store.subscribe,
  get: store.get,
  // after a sticker has been made, everything on offer counts as met
  markAll: (kinds: readonly MaterialKind[]): void => {
    const seen = [...new Set([...store.get(), ...kinds])];
    store.set(seen);
    void settings.set("materialsSeen", seen).catch(() => {});
  },
};
