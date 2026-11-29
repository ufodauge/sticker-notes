import { createStore } from "../shared/store.ts";

// The sticker the tutorial wants peeled (a placement ID), or none. The album draws that one with
// an edge curling up now and then (TeaseCanvas.tsx), and marks where the edge lifts with
// `[data-tease-grip]`, for the tutorial's finger.

export const tease = createStore<string | null>(null);
