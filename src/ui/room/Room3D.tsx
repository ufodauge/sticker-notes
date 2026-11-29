import { useReducer, useRef, type PointerEvent, type WheelEvent } from "react";
import { SURFACES } from "../../core/surface.ts";
import { events } from "../../data/events.ts";
import { stickerStore } from "../../data/sticker-store.ts";
import { testFlag } from "../../data/test-flags.ts";
import { Album } from "../album/Album.tsx";
import { deskProbe } from "../album/carry.ts";
import { pagePosition } from "../album/page-position.ts";
import { Pocket } from "../things/Pocket.tsx";
import type { AppAction } from "../app/app-state.ts";
import common from "../shared/common.module.css";
import { finishLeaving, pocketOf } from "../app/desk-actions.ts";
import { DeskShell, type Desk } from "../app/DeskShell.tsx";
import { putInDrawer } from "../things/drawer.ts";
import { debugText, t } from "../shared/messages.ts";
import { Overlays } from "../app/Overlays.tsx";
import { daylight } from "../shared/clock.ts";
import { anchors } from "../tutorial/anchors.ts";
import { contentOf } from "./room-content.ts";
import { createRoom, type Room, type ScreenBox } from "./room-scene.ts";
import styles from "./Room3D.module.css";

// The three-dimensional desk: the album's desk (`/`, unless the device cannot draw it well:
// desk-choice.ts; `?room` asks for it outright). The book stand holds a spine for each album;
// tapped, that album is laid open on the desk (the open one goes back). The open album's spread
// is painted on the 3D pages; tapped, the camera comes down over it and the 2D album is laid over
// it to work on (peel, stick, turn), until a tap beside it (or a pinch) goes back to the desk. The
// drawer and the pocket on the desk are the real ones too, and so are the toolbar and all that
// lies over the desk (the dialogs, the notes, the stamp, the tutorial: Toolbar and Overlays, shared
// with the 2D desk).
// A weak device is drawn lighter: from what the browser says of it, and from how fast it actually
// draws; drawn too slowly even so, the flat desk takes over (`onTooSlow`). Asked for outright
// (`steady`), the room stays, and says it may be heavy instead, with a way to draw it lighter.
// The light follows the device's clock (shared/clock.ts: the debug menu sets another hour, month or
// sky there); debug builds also have a control for moving things about.

type Nav = Navigator & { readonly deviceMemory?: number };

// what the browser says of the device
const weakByHints = (): boolean => {
  const n = navigator as Nav;
  return (n.deviceMemory !== undefined && n.deviceMemory < 4) || (n.hardwareConcurrency ?? 8) <= 4;
};

// drawn lighter from the start: a weak device, or the tests (the scenes they draw in parallel,
// without a GPU, would take the time other tests measure)
const startsLight = (): boolean => weakByHints() || (__DEBUG__ && testFlag("light-room"));

type Props = {
  // asked for outright (`?room`): it stays however slowly it draws
  readonly steady: boolean;
  // drawn too slowly even lighter: the flat desk instead
  readonly onTooSlow: () => void;
};

// a sticker of the album's, from its ID (in the drawer too)
const stickerOf = (id: string) => {
  const s = stickerStore.getSnapshot();
  return s.status === "ready"
    ? [...s.stickers, ...s.drawer].find((x) => x.id === id)?.sticker
    : undefined;
};

// a sticker on the desk slid to a place: saved, and pressed down there
const slidOnDesk = (placementId: string, at: { readonly u: number; readonly v: number }) => {
  const s = stickerStore.getSnapshot();
  const stickerId =
    s.status === "ready" ? s.placements.find((p) => p.id === placementId)?.stickerId : undefined;
  void stickerStore
    .update(placementId, { x: at.u, y: at.v, front: true })
    .then(() => stickerId && events.emit({ type: "sticker.landed", stickerId, how: "pressed" }));
};

// seen from where: the whole desk, on the way down to the album, close over it, on the way back
type Zoom = "desk" | "going" | "close" | "leaving";

// the drawer and the pocket open only with something in them
const holds = (what: "drawer" | "pocket"): boolean => {
  const s = stickerStore.getSnapshot();
  if (s.status !== "ready") return false;
  return (what === "drawer" ? s.drawer : pocketOf(s)).length > 0;
};

// the 2D album's book, on the screen
const bookBox = (el: HTMLElement): ScreenBox | null => {
  const book = el.querySelector("[data-open]");
  if (!book) return null;
  const r = book.getBoundingClientRect();
  return { left: r.left, top: r.top, width: r.width, height: r.height };
};

type Pinch = {
  readonly points: ReadonlyMap<number, { readonly x: number; readonly y: number }>;
  readonly start: number;
};

const spanOf = (p: Pinch["points"]): number => {
  const [a, b] = [...p.values()];
  return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
};

export function Room3D(props: Props) {
  return <DeskShell>{(desk) => <RoomDesk {...props} desk={desk} />}</DeskShell>;
}

function RoomDesk({ steady, onTooSlow, desk }: Props & { readonly desk: Desk }) {
  const { ready, stickers, app, dispatch, highlight } = desk;
  const room = useRef<Room | null>(null);
  const pinch = useRef<Pinch>({ points: new Map(), start: 0 });
  // drawn lighter (no shadows, fewer pixels); seen to draw slowly. The scene is rebuilt only when
  // `light` changes
  const flag = (_: boolean, next: boolean) => next;
  const [light, setLight] = useReducer(flag, false, startsLight);
  const [slow, setSlow] = useReducer(flag, false);
  // things moved about (debug); kept in a ref too, for a scene rebuilt (lighter) to start from
  // (read by the scene, it must not rebuild the scene when it changes)
  const [editing, setEditing] = useReducer(flag, false);
  const editingNow = useRef(false);
  const [zoom, setZoom] = useReducer((_: Zoom, next: Zoom) => next, "desk");
  // the same, for the scene's own callbacks (the tutorial's cues, the speed check) to read without
  // the scene being rebuilt at each change
  const zoomNow = useRef<Zoom>("desk");
  const go = (next: Zoom) => {
    zoomNow.current = next;
    setZoom(next);
  };
  // the room shown whole (its files loaded); until then only the album, on a plain desk
  const [shown, reveal] = useReducer(() => true, false);

  // the scene lives as long as its box; rebuilt lighter if asked
  const mount = (host: HTMLDivElement | null) => {
    if (!host) return undefined;
    const r = createRoom(host, {
      light,
      onAlbum: () => go("going"),
      onSpine: (albumId) => void stickerStore.openAlbum(albumId),
      onNewAlbum: () => void stickerStore.addAlbum(),
      onReady: reveal,
      onDrawer: () => {
        if (holds("drawer")) dispatch({ type: "open", overlay: { kind: "drawer" } });
      },
      onPocket: () => {
        if (holds("pocket")) dispatch({ type: "open", overlay: { kind: "pocket" } });
      },
      onDeskSticker: (placementId) => dispatch({ type: "select", placementId }),
      onDeskMoved: slidOnDesk,
    });
    room.current = r;
    // the light follows the clock (and what the debug menu sets there)
    const showLight = () => {
      const d = daylight.get();
      r.setWeather(d.weather);
      r.setTime(d.minutes / 60, d.month);
    };
    showLight();
    const stopClock = daylight.subscribe(showLight);
    r.setEditing(editingNow.current);
    // the album's data on the desk, kept up with the store and with the spread lying open
    const show = () => {
      const s = stickerStore.getSnapshot();
      if (s.status === "ready") r.setContent(contentOf(s, pagePosition.spread()));
    };
    const stopStore = stickerStore.subscribe(show);
    const stopTurn = pagePosition.subscribe(show);
    show();
    // a sticker come to rest (the `sticker.landed` event): the room shows it as a flight or a
    // settling
    const stopLanding = events.on((e) => {
      if (e.type === "sticker.landed") r.landed(e.how, e.stickerId, stickerOf(e.stickerId));
    });
    // a sticker carried over the desk's top is stuck where it is let go
    const stopProbe = deskProbe.set(r.deskPoint);
    // for tests: where the things are on the screen, to tap them
    if (__DEBUG__)
      Object.assign(window, {
        __room: {
          where: r.where,
          drawerOpen: r.drawerOpen,
          camera: r.camera,
          bench: r.bench,
          frames: r.frames,
          deskStickers: r.deskStickers,
          flights: r.flights,
        },
      });
    // for the tutorial's cues: the album and the pocket, while the desk is seen from afar
    const fromAfar = (thing: "album" | "pocket", size: number) => () => {
      const at = zoomNow.current === "desk";
      const p = at ? r.where(thing) : null;
      return p ? new DOMRect(p.x - size / 2, p.y - size / 2, size, size) : null;
    };
    const unanchor = [
      anchors.set("album", fromAfar("album", 96)),
      anchors.set("pocket", fromAfar("pocket", 64)),
    ];
    // drawn too slowly over its first seconds: a weak device after all. Drawn lighter then (the
    // scene is built again, and measured again); too slow even so, the flat desk
    const check = setTimeout(() => {
      const fps = r.fps();
      // not while close over the album (the scene built again would be back at the desk)
      const afar = zoomNow.current === "desk";
      if (fps >= 30 || !afar) return;
      if (steady) setSlow(true);
      else if (!light) setLight(true);
      else if (fps < 20) onTooSlow();
    }, 3000);
    return () => {
      clearTimeout(check);
      stopClock();
      stopLanding();
      stopProbe();
      unanchor.forEach((f) => f());
      stopStore();
      stopTurn();
      Reflect.deleteProperty(window, "__room");
      r.dispose();
      room.current = null;
    };
  };

  // the 2D album laid over the 3D one: once it is laid out, the camera comes down until the 3D
  // spread lies under it; when the book slides (a narrow screen shows one half) or the screen
  // turns, the camera follows
  const lay = (el: HTMLDivElement | null) => {
    if (!el) return undefined;
    const box = bookBox(el);
    if (!box || !room.current?.zoomIn(box, () => go("close"))) {
      go("desk");
      return undefined;
    }
    const follow = () => {
      const now = bookBox(el);
      if (now && el.dataset.zoom === "close") room.current?.zoomIn(now, () => undefined);
    };
    const stop = new AbortController();
    el.addEventListener(
      "transitionend",
      (e) => {
        if (e.target instanceof HTMLElement && e.target.hasAttribute("data-open")) follow();
      },
      { signal: stop.signal },
    );
    addEventListener("resize", follow, { signal: stop.signal });
    return () => stop.abort();
  };

  const leave = () => {
    if (zoom !== "close") return;
    go("leaving");
    dispatch({ type: "select", placementId: null });
    room.current?.zoomOut(() => go("desk"));
  };

  // two fingers brought together over the album: back to the desk
  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    const points = new Map(pinch.current.points).set(e.pointerId, { x: e.clientX, y: e.clientY });
    pinch.current = { points, start: spanOf(points) };
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const p = pinch.current;
    if (!p.points.has(e.pointerId)) return;
    const points = new Map(p.points).set(e.pointerId, { x: e.clientX, y: e.clientY });
    pinch.current = { ...p, points };
    if (points.size === 2 && p.start > 0 && spanOf(points) < p.start * 0.7) leave();
  };
  const onPointerEnd = (e: PointerEvent<HTMLDivElement>) => {
    const points = new Map(pinch.current.points);
    points.delete(e.pointerId);
    pinch.current = { points, start: spanOf(points) };
  };
  // a trackpad's pinch outward, or the wheel turned back beside the book
  const onWheel = (e: WheelEvent<HTMLDivElement>) => {
    if (e.deltaY > 0 && (e.ctrlKey || e.target === e.currentTarget)) leave();
  };

  const toggleEditing = () => {
    editingNow.current = !editing;
    setEditing(!editing);
    room.current?.setEditing(!editing);
  };

  // a sticker stuck on the desk, selected: its bar shows from afar too (the album has none there)
  const deskOf = (placementId: string | null) =>
    ready?.placements.find((p) => p.id === placementId && p.pageId === SURFACES.desk.id);
  const deskSelected = deskOf(app.selected)?.id ?? null;
  // thrown away from the desk: it hops into the drawer, then goes in
  const overlayDispatch = (a: AppAction) => {
    dispatch(a);
    if (a.type !== "leave" || !deskOf(a.placementId)) return;
    room.current?.discard(a.placementId, () => {
      dispatch({ type: "left" });
      void putInDrawer(a.stickerId);
    });
  };
  const liftSelected = (el: HTMLDivElement | null) => {
    room.current?.setSelected(el ? deskSelected : null);
  };

  return (
    <div
      className={styles.page}
      data-room-zoom={zoom}
      data-room-ready={ready && shown ? "" : undefined}
      ref={liftSelected}
      {...desk.drop}
    >
      <div key={light ? "light" : "full"} ref={mount} className={styles.stage} />
      {ready && zoom !== "desk" && (
        <div
          ref={lay}
          className={styles.close}
          data-zoom={zoom}
          inert={zoom !== "close"}
          onClick={(e) => {
            if (e.target === e.currentTarget) leave();
          }}
          onPointerDownCapture={onPointerDown}
          onPointerMoveCapture={onPointerMove}
          onPointerUpCapture={onPointerEnd}
          onPointerCancelCapture={onPointerEnd}
          onWheel={onWheel}
        >
          <div className={styles.album}>
            <Album
              snap={ready}
              selected={app.selected}
              highlight={highlight}
              leaving={app.leaving?.placementId ?? null}
              onSelect={(placementId) => dispatch({ type: "select", placementId })}
              onLeft={() => finishLeaving(app, dispatch)}
            />
          </div>
          {/* close over the album the 3D pocket is out of sight: the 2D one lies at the corner,
              to pull a sticker from straight onto the page (as on the 2D desk) */}
          {stickers.length > 0 && (
            <Pocket
              stickers={pocketOf(ready)}
              highlight={highlight}
              onOpen={() => dispatch({ type: "open", overlay: { kind: "pocket" } })}
            />
          )}
        </div>
      )}
      {desk.toolbar}
      {/* the corner away from the toolbar: the warning and the controls (folded away by default,
          so the desk's front, the drawer, can be seen on a small screen) */}
      <div className={styles.corner} hidden={zoom !== "desk"}>
        {steady && (slow || weakByHints()) && (
          <p className={styles.warn} role="status">
            {t.room.weak}
            {!light && (
              <button type="button" className={common.button} onClick={() => setLight(true)}>
                {t.room.lighter}
              </button>
            )}
          </p>
        )}
        {__DEBUG__ && (
          <details className={styles.panel}>
            <summary className={styles.summary}>{debugText.room.controls}</summary>
            <div className={styles.controls}>
              <button
                type="button"
                className={common.button}
                aria-pressed={editing}
                data-on={editing || undefined}
                onClick={toggleEditing}
              >
                {debugText.room.edit}
              </button>
              <p className={common.muted}>{debugText.room.hint}</p>
            </div>
          </details>
        )}
      </div>
      <Overlays
        ready={ready}
        app={app}
        dispatch={overlayDispatch}
        actions={zoom === "close" || (zoom === "desk" && deskSelected !== null)}
      />
    </div>
  );
}
