import { useId, type CSSProperties, type MouseEvent } from "react";
import { ALBUM_COVERS, ALBUM_LIMIT, type Album } from "../../core/album.ts";
import { stickerStore } from "../../data/sticker-store.ts";
import { t } from "../shared/messages.ts";
import styles from "./AlbumChooser.module.css";

// The flat desk's book stand, small: the open album's spine on the page tag; pressed, the spines
// of all the albums (the open one stands out) and a blank one to begin a new album.

type Props = {
  readonly albums: readonly Album[];
  readonly album: Album;
};

const cover = (a: Album) => ({ "--cover": ALBUM_COVERS[a.cover] }) as CSSProperties;

// a choice made: the spines are put away
const putAway = (e: MouseEvent<HTMLElement>) =>
  e.currentTarget.closest<HTMLElement>("[popover]")?.hidePopover();

export function AlbumChooser({ albums, album }: Props) {
  const id = useId();
  return (
    <>
      <button
        type="button"
        className={styles.open}
        popoverTarget={id}
        aria-label={t.albums.stand}
        title={t.albums.stand}
        style={cover(album)}
        data-album-spine=""
      />
      <div id={id} popover="auto" className={styles.stand} data-album-stand="">
        {albums.map((a, i) => (
          <button
            key={a.id}
            type="button"
            className={styles.spine}
            style={cover(a)}
            aria-label={t.albums.album(i + 1)}
            title={t.albums.album(i + 1)}
            aria-pressed={a.id === album.id}
            onClick={(e) => {
              putAway(e);
              void stickerStore.openAlbum(a.id);
            }}
          />
        ))}
        {albums.length < ALBUM_LIMIT && (
          <button
            type="button"
            className={styles.blank}
            aria-label={t.albums.add}
            title={t.albums.add}
            onClick={(e) => {
              putAway(e);
              void stickerStore.addAlbum();
            }}
          >
            <span aria-hidden="true">+</span>
          </button>
        )}
      </div>
    </>
  );
}
