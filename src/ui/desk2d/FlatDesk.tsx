import { Drawer } from "../things/Drawer.tsx";
import { Pocket } from "../things/Pocket.tsx";
import styles from "./FlatDesk.module.css";
import { finishLeaving, pocketOf } from "../app/desk-actions.ts";
import { DeskShell } from "../app/DeskShell.tsx";
import { Overlays } from "../app/Overlays.tsx";
import { DeskView } from "./DeskView.tsx";

// The 2D desk: the toolbar, the desk with the album, the drawer and the pocket, and what lies
// over them (DeskShell and Overlays, shared with the 3D desk).
export function FlatDesk() {
  return (
    <DeskShell albums>
      {({ ready, stickers, app, dispatch, highlight, toolbar, drop }) => (
        <div className={styles.shell}>
          {toolbar}
          <main className={styles.main} {...drop}>
            {ready && (
              <DeskView
                snap={ready}
                selected={app.selected}
                highlight={highlight}
                leaving={app.leaving?.placementId ?? null}
                onSelect={(placementId) => dispatch({ type: "select", placementId })}
                onLeft={() => finishLeaving(app, dispatch)}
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
          </main>
          <Overlays ready={ready} app={app} dispatch={dispatch} actions />
        </div>
      )}
    </DeskShell>
  );
}
