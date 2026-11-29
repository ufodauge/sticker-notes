import { createStore } from "../shared/store.ts";

// The sticker just received that has not been answered yet: the create button beats for it,
// and one made then is given back to it (its QR comes up for that person). Answered once that QR
// is put away. Not kept across reloads.

export const giveBack = createStore<string | null>(null);
