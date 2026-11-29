import { useSyncExternalStore, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import { t } from "../shared/messages.ts";
import styles from "./PageIndicator.module.css";
import { pagePosition, showPage } from "./page-position.ts";

// The page tag: where the open album is (its cloth along the tag's edge), and before it what the
// desk lays there (the flat desk: the album's spine, to change albums).
export function PageIndicator(props: {
  readonly count: number;
  readonly cover: string | undefined;
  readonly children?: ReactNode;
}) {
  const { count, cover, children } = props;
  const index = useSyncExternalStore(pagePosition.subscribe, pagePosition.spread);
  if (count < 1) return null;
  const current = Math.min(index, count - 1);
  const jump = (e: PointerEvent<HTMLButtonElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const at = Math.floor(((e.clientX - r.left) / r.width) * count);
    showPage(Math.min(count - 1, Math.max(0, at)) * 2);
  };
  return (
    <div
      className={styles.indicator}
      style={cover ? ({ "--cover": cover } as CSSProperties) : undefined}
      data-cover={cover}
    >
      {children}
      <span className={styles.count} aria-live="polite">
        {current + 1} / {count}
      </span>
      <button
        type="button"
        className={styles.track}
        aria-label={t.album.pageJump}
        onPointerDown={jump}
        style={{ "--n": count, "--i": current } as CSSProperties}
      >
        <span className={styles.thumb} />
      </button>
    </div>
  );
}
