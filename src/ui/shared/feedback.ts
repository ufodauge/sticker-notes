import type { Landing } from "../../core/events.ts";
import { createStore } from "./store.ts";

// the sticker last come to rest, and how (core/events.ts); each one told apart by its nonce
export type Highlight = {
  readonly stickerId: string;
  readonly effect: Landing;
  readonly nonce: number;
};

export type Toast = {
  readonly id: number;
  readonly text: string;
  readonly persistent?: boolean;
};

// a stamp pressed over the desk when a sticker comes from someone new: the nth person met
export type Stamp = { readonly n: number; readonly id: number };

type Feedback = {
  readonly toast: Toast | null;
  readonly highlight: Highlight | null;
  readonly stamp: Stamp | null;
};

const SHOW_MS = 6000;

const store = createStore<Feedback>({ toast: null, highlight: null, stamp: null });
const publish = store.set;
const state: { seq: number; timer: ReturnType<typeof setTimeout> | undefined } = {
  seq: 0,
  timer: undefined,
};

function showToast(t: Omit<Toast, "id"> | null): Toast | null {
  clearTimeout(state.timer);
  if (!t) return null;
  const toast = { ...t, id: ++state.seq };
  if (!toast.persistent) state.timer = setTimeout(() => feedback.dismiss(toast.id), SHOW_MS);
  return toast;
}

export const feedback = {
  subscribe: store.subscribe,
  get: store.get,

  toast: (t: Omit<Toast, "id"> | null): void => publish({ ...store.get(), toast: showToast(t) }),

  // a sticker come to rest (the `sticker.landed` event, ui/app/reactions.ts): shown where it is
  highlight: (stickerId: string, effect: Landing): void =>
    publish({ ...store.get(), highlight: { stickerId, effect, nonce: ++state.seq } }),

  stamp: (n: number): void => publish({ ...store.get(), stamp: { n, id: ++state.seq } }),
  // the stamp has faded away
  unstamp: (id: number): void => {
    if (store.get().stamp?.id === id) publish({ ...store.get(), stamp: null });
  },

  dismiss: (id: number): void => {
    if (store.get().toast?.id === id) publish({ ...store.get(), toast: null });
  },
};
