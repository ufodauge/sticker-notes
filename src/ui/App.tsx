import { useReducer, useSyncExternalStore } from "react";
import { stickerStore } from "../data/sticker-store.ts";
import { Drawer } from "./album/Drawer.tsx";
import { Pocket } from "./album/Pocket.tsx";
import { initialState, reducer } from "./app-state.ts";
import styles from "./App.module.css";
import common from "./common.module.css";
import { debug } from "./debug.ts";
import { finishLeaving, imageDrop, openCreate, pocketOf } from "./desk-actions.ts";
import { feedback } from "./feedback.ts";
import { t } from "./messages.ts";
import { Overlays } from "./Overlays.tsx";
import { daylight } from "./scene/clock.ts";
import { DeskView } from "./scene/DeskView.tsx";
import { lightStyle } from "./scene/light-style.ts";
import { DaylightLayer } from "./scene/Room.tsx";
import { Toolbar } from "./Toolbar.tsx";

// The 2D desk: the toolbar, the desk with the album, the drawer and the pocket, and what lies
// over them (Overlays, shared with the 3D desk).
export function App() {
  const snap = useSyncExternalStore(stickerStore.subscribe, stickerStore.getSnapshot);
  const { highlight } = useSyncExternalStore(feedback.subscribe, feedback.get);
  const [state, dispatch] = useReducer(reducer, initialState);
  const day = useSyncExternalStore(daylight.subscribe, daylight.get);
  useSyncExternalStore(debug.subscribe, debug.get);

  const [dropping, setDropping] = useReducer((_: boolean, next: boolean) => next, false);

  if (snap.status === "error") {
    return <p className={`${common.warn} ${styles.error}`}>{t.app.storageUnavailable}</p>;
  }
  const ready = snap.status === "ready" ? snap : null;
  const stickers = ready?.stickers ?? [];
  return (
    <div className={styles.shell}>
      <Toolbar
        ready={ready}
        onCreate={() => openCreate(dispatch, stickers)}
        onOpen={(kind) => dispatch({ type: "open", overlay: { kind } })}
        albums
      />

      <main
        className={styles.main}
        style={lightStyle(day.light)}
        data-phase={day.phase}
        data-dropping={dropping || undefined}
        {...imageDrop(setDropping, (file) => openCreate(dispatch, stickers, { file }))}
      >
        {ready && (
          <DeskView
            snap={ready}
            selected={state.selected}
            highlight={highlight}
            leaving={state.leaving?.placementId ?? null}
            onSelect={(placementId) => dispatch({ type: "select", placementId })}
            onLeft={() => finishLeaving(state, dispatch)}
          />
        )}
        {ready && (
          <Drawer
            stickers={ready.drawer}
            highlight={highlight}
            onOpen={() => dispatch({ type: "open", overlay: { kind: "drawer" } })}
          />
        )}
        {ready && stickers.length > 0 && (
          <Pocket
            stickers={pocketOf(ready)}
            highlight={highlight}
            onOpen={() => dispatch({ type: "open", overlay: { kind: "pocket" } })}
          />
        )}
        <DaylightLayer light={day.light} />
      </main>

      <Overlays ready={ready} app={state} dispatch={dispatch} actions />
    </div>
  );
}
