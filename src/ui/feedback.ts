import { createStore } from "./store.ts";

export type Highlight = {
  readonly stickerId: string;
  // pocket: dropped into the pocket; lifted: just put on a page, not yet pressed down
  // drawer: put away in the desk's drawer
  readonly effect: "arrive" | "wiggle" | "pocket" | "lifted" | "pressed" | "drawer";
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

  landed: (stickerId: string, effect: Highlight["effect"], t: Omit<Toast, "id"> | null): void =>
    publish({
      ...store.get(),
      highlight: { stickerId, effect, nonce: ++state.seq },
      toast: t ? showToast(t) : store.get().toast,
    }),

  stamp: (n: number): void => publish({ ...store.get(), stamp: { n, id: ++state.seq } }),
  // the stamp has faded away
  unstamp: (id: number): void => {
    if (store.get().stamp?.id === id) publish({ ...store.get(), stamp: null });
  },

  dismiss: (id: number): void => {
    if (store.get().toast?.id === id) publish({ ...store.get(), toast: null });
  },
};
