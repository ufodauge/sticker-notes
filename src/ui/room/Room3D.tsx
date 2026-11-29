import {
  useReducer,
  useRef,
  useSyncExternalStore,
  type PointerEvent,
  type WheelEvent,
} from "react";
import { SURFACES } from "../../core/surface.ts";
import { stickerStore } from "../../data/sticker-store.ts";
import { testFlag } from "../../data/test-flags.ts";
import { Album } from "../album/Album.tsx";
import { deskProbe } from "../album/carry.ts";
import { pagePosition } from "../album/page-position.ts";
import { Pocket } from "../album/Pocket.tsx";
import { initialState, reducer, type AppAction } from "../app-state.ts";
import common from "../common.module.css";
import { finishLeaving, imageDrop, openCreate, pocketOf } from "../desk-actions.ts";
import { putInDrawer } from "../drawer.ts";
import { feedback } from "../feedback.ts";
import { debugText, t } from "../messages.ts";
import { Overlays } from "../Overlays.tsx";
import { daylight } from "../scene/clock.ts";
import { Toolbar } from "../Toolbar.tsx";
import { anchors } from "../tutorial/anchors.ts";
import { contentOf } from "./room-content.ts";
import { createRoom, type Room, type ScreenBox, type Weather } from "./room-scene.ts";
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
// The light follows the device's clock; debug builds also have controls for the hour, the month,
// the weather and moving things about.

type Nav = Navigator & { readonly deviceMemory?: number };

// what the browser says of the device
const weakByHints = (): boolean => {
  const n = navigator as Nav;
  return (n.deviceMemory !== undefined && n.deviceMemory < 4) || (n.hardwareConcurrency ?? 8) <= 4;
};

const WEATHERS: readonly Weather[] = ["clear", "cloudy", "rain", "snow"];

// drawn lighter from the start: a weak device, or the tests (the scenes they draw in parallel,
// without a GPU, would take the time other tests measure)
const startsLight = (): boolean => weakByHints() || (DEBUG_BUILD && testFlag("light-room"));

type Controls = {
  readonly hour: number;
  readonly month: number;
  readonly weather: Weather;
  readonly editing: boolean;
  // the hour set by hand (debug): the clock no longer moves it
  readonly byHand: boolean;
};

type Props = {
  // asked for outright (`?room`): it stays however slowly it draws
  readonly steady: boolean;
  // drawn too slowly even lighter: the flat desk instead
  readonly onTooSlow: () => void;
};

// debug builds: the controls, and where things are for the tests (the build flag is written out
// here, not taken from debug-build.ts: this module is its own chunk, loaded by a dynamic import,
// and only a flag written out here is folded for it, so a production build leaves them out)
const DEBUG_BUILD = import.meta.env.DEV || import.meta.env.VITE_DEBUG === "1";

const clockHour = () => daylight.get().minutes / 60;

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
    .then(() => stickerId && feedback.landed(stickerId, "pressed", null));
};

// the hour and the month now, a clear sky
const startingControls = (): Controls => ({
  hour: clockHour(),
  month: new Date().getMonth() + 1,
  weather: "clear",
  editing: false,
  byHand: false,
});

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

export function Room3D({ steady, onTooSlow }: Props) {
  const room = useRef<Room | null>(null);
  const pinch = useRef<Pinch>({ points: new Map(), start: 0 });
  const [c, set] = useReducer(
    (s: Controls, next: Partial<Controls>) => ({ ...s, ...next }),
    null,
    startingControls,
  );
  // drawn lighter (no shadows, fewer pixels); seen to draw slowly. Kept apart from the controls:
  // the scene is rebuilt only when `light` changes (with the controls in one object, the scene
  // was rebuilt every time it was found slow, and found slow again, over and over)
  const flag = (_: boolean, next: boolean) => next;
  const [light, setLight] = useReducer(flag, false, startsLight);
  const [slow, setSlow] = useReducer(flag, false);
  // what the controls were last set to, for a scene rebuilt (lighter) to start from
  const latest = useRef(c);
  const [zoom, setZoom] = useReducer((_: Zoom, next: Zoom) => next, "desk");
  // the room shown whole (its files loaded); until then only the album, on a plain desk
  const [shown, reveal] = useReducer(() => true, false);
  const [app, dispatch] = useReducer(reducer, initialState);
  const snap = useSyncExternalStore(stickerStore.subscribe, stickerStore.getSnapshot);
  const { highlight } = useSyncExternalStore(feedback.subscribe, feedback.get);
  const [dropping, setDropping] = useReducer((_: boolean, next: boolean) => next, false);

  // the scene lives as long as its box; rebuilt lighter if asked
  const mount = (host: HTMLDivElement | null) => {
    if (!host) return undefined;
    const r = createRoom(host, {
      light,
      onAlbum: () => setZoom("going"),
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
    r.setTime(latest.current.hour, latest.current.month);
    r.setWeather(latest.current.weather);
    r.setEditing(latest.current.editing);
    // the album's data on the desk, kept up with the store and with the spread lying open
    const show = () => {
      const s = stickerStore.getSnapshot();
      if (s.status === "ready") r.setContent(contentOf(s, pagePosition.spread()));
    };
    const stopStore = stickerStore.subscribe(show);
    const stopTurn = pagePosition.subscribe(show);
    show();
    // what lands (feedback): the room shows it as a flight or a settling
    const seen = { nonce: feedback.get().highlight?.nonce ?? 0 };
    const stopFeedback = feedback.subscribe(() => {
      const h = feedback.get().highlight;
      if (!h || h.nonce === seen.nonce) return;
      seen.nonce = h.nonce;
      r.landed(h.effect, h.stickerId, stickerOf(h.stickerId));
    });
    // a sticker carried over the desk's top is stuck where it is let go
    const stopProbe = deskProbe.set(r.deskPoint);
    // the light follows the clock (unless the hour was set by hand)
    const stopClock = daylight.subscribe(() => {
      if (!latest.current.byHand) r.setTime(clockHour(), latest.current.month);
    });
    // for tests: where the things are on the screen, to tap them
    if (DEBUG_BUILD)
      Object.assign(window, {
        __room: {
          where: r.where,
          drawerOpen: r.drawerOpen,
          camera: r.camera,
          bench: r.bench,
          deskStickers: r.deskStickers,
          flights: r.flights,
        },
      });
    // for the tutorial's cues: the album and the pocket, while the desk is seen from afar
    const fromAfar = (thing: "album" | "pocket", size: number) => () => {
      const at = host.closest("[data-room-zoom]")?.getAttribute("data-room-zoom") === "desk";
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
      const afar = host.closest("[data-room-zoom]")?.getAttribute("data-room-zoom") === "desk";
      if (fps >= 30 || !afar) return;
      if (steady) setSlow(true);
      else if (!light) setLight(true);
      else if (fps < 20) onTooSlow();
    }, 3000);
    return () => {
      clearTimeout(check);
      stopClock();
      stopFeedback();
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
    if (!box || !room.current?.zoomIn(box, () => setZoom("close"))) {
      setZoom("desk");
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
    setZoom("leaving");
    dispatch({ type: "select", placementId: null });
    room.current?.zoomOut(() => setZoom("desk"));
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

  const change = (next: Partial<Controls>) => {
    const s = { ...c, ...next, byHand: c.byHand || next.hour !== undefined };
    latest.current = s;
    set(s);
    room.current?.setTime(s.hour, s.month);
    room.current?.setWeather(s.weather);
    room.current?.setEditing(s.editing);
  };

  if (snap.status === "error") {
    return <p className={`${common.warn} ${styles.error}`}>{t.app.storageUnavailable}</p>;
  }
  const ready = snap.status === "ready" ? snap : null;
  const stickers = ready?.stickers ?? [];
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
      data-dropping={dropping || undefined}
      ref={liftSelected}
      {...imageDrop(setDropping, (file) => openCreate(dispatch, stickers, { file }))}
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
      <Toolbar
        ready={ready}
        onCreate={() => openCreate(dispatch, stickers)}
        onOpen={(kind) => dispatch({ type: "open", overlay: { kind } })}
      />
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
        {DEBUG_BUILD && (
          <details className={styles.panel}>
            <summary className={styles.summary}>{debugText.room.controls}</summary>
            <div className={styles.controls}>
              <label className={styles.field}>
                <span>{debugText.room.hour(c.hour)}</span>
                <input
                  type="range"
                  min={0}
                  max={24}
                  step={0.25}
                  value={c.hour}
                  onChange={(e) => change({ hour: Number(e.currentTarget.value) })}
                />
              </label>
              <label className={styles.field}>
                <span>{debugText.room.month(c.month)}</span>
                <input
                  type="range"
                  min={1}
                  max={12}
                  step={1}
                  value={c.month}
                  onChange={(e) => change({ month: Number(e.currentTarget.value) })}
                />
              </label>
              <div className={common.row} role="radiogroup" aria-label={debugText.room.weather}>
                {WEATHERS.map((w) => (
                  <button
                    key={w}
                    type="button"
                    role="radio"
                    aria-checked={c.weather === w}
                    className={common.button}
                    data-on={c.weather === w || undefined}
                    onClick={() => change({ weather: w })}
                  >
                    {debugText.room.weathers[w]}
                  </button>
                ))}
              </div>
              <button
                type="button"
                className={common.button}
                aria-pressed={c.editing}
                data-on={c.editing || undefined}
                onClick={() => change({ editing: !c.editing })}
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
