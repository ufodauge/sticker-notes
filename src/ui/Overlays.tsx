import { lazy, Suspense, useSyncExternalStore, type Dispatch } from "react";
import { sortedPages } from "../core/album.ts";
import { layoutAlbum } from "../core/print.ts";
import { events } from "../data/events.ts";
import { stickerStore, type AddResult, type Ready } from "../data/sticker-store.ts";
import { ActionBar } from "./ActionBar.tsx";
import { CarryLayer } from "./album/CarryLayer.tsx";
import { DrawerDialog } from "./album/DrawerDialog.tsx";
import { pagePosition } from "./album/page-position.ts";
import { PocketDialog } from "./album/PocketDialog.tsx";
import type { AppAction, AppState } from "./app-state.ts";
import { pocketOf } from "./desk-actions.ts";
import { BackDialog } from "./dialogs/back/BackDialog.tsx";
import { CreateDialog } from "./dialogs/create/CreateDialog.tsx";
import { DebugDialog } from "./dialogs/debug/DebugDialog.tsx";
import { MenuDialog } from "./dialogs/menu/MenuDialog.tsx";
import { PeopleDialog } from "./dialogs/people/PeopleDialog.tsx";
import { PrintDialog } from "./dialogs/print/PrintDialog.tsx";
import { PrinterCopy } from "./dialogs/print/Sheets.tsx";
import { QrDialog } from "./dialogs/QrDialog.tsx";
import { DEBUG_BUILD } from "./debug-build.ts";
import { feedback } from "./feedback.ts";
import { flowPanel } from "./flows/flow-panel.ts";
import { giveBack } from "./give-back.ts";
import { printMode } from "./print-mode.ts";
import { Stamp } from "./Stamp.tsx";
import { Toast } from "./Toast.tsx";
import { Tutorial } from "./tutorial/Tutorial.tsx";
import { makesAtOnce, tutorial } from "./tutorial/tutorial-store.ts";

// Debug builds only: the flow view (the build flag is written out here so that a production
// build leaves the panel's chunk out, as main.tsx does for the sample page).
const FlowPanel =
  import.meta.env.DEV || import.meta.env.VITE_DEBUG === "1"
    ? lazy(() => import("./flows/FlowPanel.tsx").then((m) => ({ default: m.FlowPanel })))
    : null;

type Props = {
  readonly ready: Ready | null;
  readonly app: AppState;
  readonly dispatch: Dispatch<AppAction>;
  // whether the selected sticker's bar may show (on the 3D desk, only close over the album)
  readonly actions: boolean;
};

// What lies over the desk, the 2D one and the 3D one alike: the selected sticker's bar, the
// sticker being carried, the tutorial's cues, the stamp and the note, the dialogs, and the copy
// a browser prints.
export function Overlays({ ready, app, dispatch, actions }: Props) {
  const { toast, stamp } = useSyncExternalStore(feedback.subscribe, feedback.get);
  const printing = useSyncExternalStore(printMode.subscribe, printMode.get);
  const flowsOpen = useSyncExternalStore(flowPanel.subscribe, flowPanel.open);
  const atOnce = useSyncExternalStore(tutorial.subscribe, makesAtOnce);

  const stickers = ready?.stickers ?? [];
  const mine = stickers.filter((s) => s.origin === "mine");
  const selectedPlacement = ready?.placements.find((p) => p.id === app.selected);
  const selectedSticker = stickers.find((s) => s.id === selectedPlacement?.stickerId);
  const overlay = app.overlay;
  const qrSticker =
    overlay.kind === "qr" ? stickers.find((s) => s.id === overlay.stickerId) : undefined;
  const backSticker =
    overlay.kind === "back" ? stickers.find((s) => s.id === overlay.stickerId) : undefined;
  const opened = app.opened;
  const close = () => dispatch({ type: "close", opened });

  const onSaved = (stickerId: string, result: AddResult) => {
    events.emit({ type: "sticker.created", stickerId });
    // one's own goes straight onto the page in view (the pocket is for what others give)
    if (result.kind === "added") {
      const open = ready ? sortedPages(ready.pages)[pagePosition.spread()]?.id : undefined;
      void stickerStore
        .place(stickerId, { near: open })
        .then(() => feedback.landed(stickerId, "arrive", null));
    } else feedback.landed(stickerId, "wiggle", null);
    // made to give back for one just received: its QR comes up at once
    const returnTo = overlay.kind === "create" ? overlay.returnTo : undefined;
    if (returnTo) dispatch({ type: "open", overlay: { kind: "qr", stickerId, returnTo } });
  };

  return (
    <>
      {actions && selectedPlacement && selectedSticker && !app.leaving && (
        <ActionBar
          key={selectedPlacement.id}
          sticker={selectedSticker}
          onQr={() =>
            dispatch({ type: "open", overlay: { kind: "qr", stickerId: selectedSticker.id } })
          }
          onBack={() =>
            dispatch({ type: "open", overlay: { kind: "back", stickerId: selectedSticker.id } })
          }
          onDiscard={() =>
            dispatch({
              type: "leave",
              placementId: selectedPlacement.id,
              stickerId: selectedSticker.id,
            })
          }
        />
      )}
      <CarryLayer />
      <Tutorial />
      {FlowPanel && flowsOpen && (
        <Suspense fallback={null}>
          <FlowPanel />
        </Suspense>
      )}
      {stamp && <Stamp key={stamp.id} stamp={stamp} onDone={() => feedback.unstamp(stamp.id)} />}
      {toast && <Toast key={toast.id} toast={toast} onDismiss={() => feedback.dismiss(toast.id)} />}

      {overlay.kind === "create" && (
        <CreateDialog
          key={opened}
          file={overlay.file}
          onClose={() => {
            events.emit({ type: "create.closed" });
            close();
          }}
          onSaved={onSaved}
          quick={atOnce}
        />
      )}
      {qrSticker && overlay.kind === "qr" && (
        <QrDialog
          key={opened}
          initial={qrSticker}
          mine={overlay.returnTo ? mine : []}
          to={stickers.find((s) => s.id === overlay.returnTo)?.sticker}
          onClose={() => {
            events.emit({ type: "qr.closed" });
            // given back: the create button stops beating
            if (overlay.returnTo) giveBack.set(null);
            close();
          }}
        />
      )}
      {ready && overlay.kind === "print" && (
        <PrintDialog key={opened} album={ready} onClose={close} />
      )}
      {overlay.kind === "menu" && (
        <MenuDialog
          key={opened}
          onClose={close}
          onPeople={() => dispatch({ type: "open", overlay: { kind: "people" } })}
        />
      )}
      {backSticker && (
        <BackDialog
          key={opened}
          sticker={backSticker}
          all={stickers}
          onPerson={(focus) => dispatch({ type: "open", overlay: { kind: "people", focus } })}
          onClose={close}
        />
      )}
      {overlay.kind === "people" && (
        <PeopleDialog key={opened} stickers={stickers} focus={overlay.focus} onClose={close} />
      )}
      {DEBUG_BUILD && overlay.kind === "debug" && <DebugDialog key={opened} onClose={close} />}
      {ready && overlay.kind === "drawer" && (
        <DrawerDialog key={opened} stickers={ready.drawer} onClose={close} />
      )}
      {ready && overlay.kind === "pocket" && (
        <PocketDialog
          key={opened}
          stickers={pocketOf(ready)}
          pageIds={sortedPages(ready.pages).map((p) => p.id)}
          onClose={close}
        />
      )}
      {printing && ready && overlay.kind !== "print" && (
        <PrinterCopy
          sheets={layoutAlbum(ready.pages, ready.placements)}
          stickers={ready.stickers}
          cutLine={false}
        />
      )}
    </>
  );
}
