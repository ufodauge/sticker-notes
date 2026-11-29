import { useReducer, useSyncExternalStore, type Dispatch, type ReactNode } from "react";
import { stickerStore, type Ready, type StoredSticker } from "../../data/sticker-store.ts";
import { initialState, reducer, type AppAction, type AppState } from "./app-state.ts";
import common from "../shared/common.module.css";
import { debug } from "../debug/debug.ts";
import { imageDrop, openCreate } from "./desk-actions.ts";
import styles from "./DeskShell.module.css";
import { feedback, type Highlight } from "../shared/feedback.ts";
import { t } from "../shared/messages.ts";
import { Toolbar } from "./Toolbar.tsx";

// What the 2D desk and the 3D one have alike, handed to the desk to lay out: the album's data, the
// app's state (what is open, what is selected), what was last highlighted, the toolbar, and the
// props that take a picture dropped on the desk. What lies over the desk (Overlays) each desk puts
// down itself, with its own say over the selected sticker's bar.
export type Desk = {
  readonly ready: Ready | null;
  readonly stickers: readonly StoredSticker[];
  readonly app: AppState;
  readonly dispatch: Dispatch<AppAction>;
  readonly highlight: Highlight | null;
  readonly toolbar: ReactNode;
  // for the element that takes a dropped picture (made into a sticker)
  readonly drop: ReturnType<typeof imageDrop> & { readonly "data-dropping"?: true };
};

type Props = {
  // the albums chosen from the toolbar's page tag (the flat desk: the 3D one has its book stand)
  readonly albums?: boolean;
  readonly children: (desk: Desk) => ReactNode;
};

// The desk's shell, the same for either desk: the store read, its error shown, the app's state
// kept; the desk itself lays out the rest.
export function DeskShell({ albums, children }: Props) {
  const snap = useSyncExternalStore(stickerStore.subscribe, stickerStore.getSnapshot);
  const { highlight } = useSyncExternalStore(feedback.subscribe, feedback.get);
  const [app, dispatch] = useReducer(reducer, initialState);
  useSyncExternalStore(debug.subscribe, debug.get);
  const [dropping, setDropping] = useReducer((_: boolean, next: boolean) => next, false);

  if (snap.status === "error") {
    return <p className={`${common.warn} ${styles.error}`}>{t.app.storageUnavailable}</p>;
  }
  const ready = snap.status === "ready" ? snap : null;
  const stickers = ready?.stickers ?? [];
  return children({
    ready,
    stickers,
    app,
    dispatch,
    highlight,
    toolbar: (
      <Toolbar
        ready={ready}
        onCreate={() => openCreate(dispatch, stickers)}
        onOpen={(kind) => dispatch({ type: "open", overlay: { kind } })}
        albums={albums}
      />
    ),
    drop: {
      ...(dropping ? { "data-dropping": true } : {}),
      ...imageDrop(setDropping, (file) => openCreate(dispatch, stickers, { file })),
    },
  });
}
