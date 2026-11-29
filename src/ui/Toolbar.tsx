import { useSyncExternalStore } from "react";
import { ALBUM_COVERS } from "../core/album.ts";
import type { Ready } from "../data/sticker-store.ts";
import { AlbumChooser } from "./album/AlbumChooser.tsx";
import { PageIndicator } from "./album/PageIndicator.tsx";
import common from "./common.module.css";
import { debug } from "./debug.ts";
import { DEBUG_BUILD } from "./debug-build.ts";
import { availableMaterials, materialsSeen } from "./dialogs/create/materials-seen.ts";
import { giveBack } from "./give-back.ts";
import { debugText, t } from "./messages.ts";
import { PixelIcon } from "./PixelIcon.tsx";
import styles from "./Toolbar.module.css";

type Props = {
  readonly ready: Ready | null;
  readonly onCreate: () => void;
  readonly onOpen: (kind: "print" | "menu" | "debug") => void;
  // the albums chosen from the page tag (the flat desk: the 3D one has its book stand)
  readonly albums?: boolean;
};

// The toolbar: things lying on the desk (the 2D desk and the 3D one alike), no bar of its own.
// The page in view, then create, print and the menu as pixel-art stickers. Along the top, or the
// bottom on a phone.
export function Toolbar({ ready, onCreate, onOpen, albums }: Props) {
  const debugOn = useSyncExternalStore(debug.subscribe, () => debug.get().on);
  const answering = useSyncExternalStore(giveBack.subscribe, giveBack.get) !== null;
  const seenMaterials = useSyncExternalStore(materialsSeen.subscribe, materialsSeen.get);
  // a material has opened up that the maker has not met yet
  const newMaterial =
    ready !== null && availableMaterials().some((k) => !seenMaterials.includes(k));
  const count = ready?.stickers.length ?? 0;
  return (
    <nav className={styles.toolbar} aria-label={t.app.toolbar} data-toolbar="">
      <PageIndicator
        count={Math.max(1, ready?.pages.length ?? 0)}
        cover={ready ? ALBUM_COVERS[ready.album.cover] : undefined}
      >
        {albums && ready && <AlbumChooser albums={ready.albums} album={ready.album} />}
      </PageIndicator>
      <button
        type="button"
        className={`${common.icon} ${styles.beater}`}
        aria-label={t.app.create.label}
        aria-description={newMaterial ? t.app.newMaterial : undefined}
        title={newMaterial ? t.app.newMaterial : t.app.create.tooltip}
        data-beat={answering || undefined}
        onClick={onCreate}
      >
        <PixelIcon name="create" />
      </button>
      {count > 0 && (
        <button
          type="button"
          className={common.icon}
          aria-label={t.app.print}
          title={t.app.print}
          onClick={() => onOpen("print")}
        >
          <PixelIcon name="print" />
        </button>
      )}
      {DEBUG_BUILD && debugOn && (
        <button
          type="button"
          className={common.icon}
          aria-label={debugText.open}
          title={debugText.open}
          onClick={() => onOpen("debug")}
        >
          <PixelIcon name="debug" />
        </button>
      )}
      <button
        type="button"
        className={common.icon}
        aria-label={t.app.menu}
        title={t.app.menu}
        onClick={() => onOpen("menu")}
      >
        <PixelIcon name="menu" />
      </button>
    </nav>
  );
}
