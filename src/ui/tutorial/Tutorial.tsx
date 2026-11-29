import { Check, Pointer } from "lucide-react";
import { useSyncExternalStore } from "react";
import { stateOf } from "../../core/flows.ts";
import type { TutorialFlow } from "../../core/tutorial.ts";
import common from "../shared/common.module.css";
import { t } from "../shared/messages.ts";
import styles from "./Tutorial.module.css";
import { tease } from "../album/tease.ts";
import { anchors } from "./anchors.ts";
import { tutorial } from "./tutorial-store.ts";

// The first time through, shown rather than told. Each step shows itself on the real thing: one
// sample sticker's corner lifting as if it would come off, the page's corner folding over, the
// create button (or the pocket) beating. Only if nothing is done for a while does a ghostly
// finger show how. A tick as each is done; at the end, one card says what comes next. It can be
// done by going through it.

type Point = { readonly x: number; readonly y: number };
type Cue = {
  // what draws attention over the thing (the sticker lifts by itself), a folding page corner, or
  // a beating ring
  readonly mark: "none" | "dogear" | "edge" | "ring";
  readonly at: DOMRect;
  // the finger's path (a tap when it does not move)
  readonly from: Point;
  readonly to: Point;
};

const centre = (r: DOMRect): Point => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 });

const onScreen = (r: DOMRect): boolean => {
  const c = centre(r);
  return r.width > 0 && c.x > 0 && c.x < innerWidth && c.y > 0 && c.y < innerHeight;
};

// the first of these on the screen (not on the half of the album, or the desk, out of view)
const visibleElement = (selector: string): Element | undefined =>
  [...document.querySelectorAll(selector)].find((el) => onScreen(el.getBoundingClientRect()));

const visible = (selector: string): DOMRect | undefined =>
  visibleElement(selector)?.getBoundingClientRect();

// a thing of the 3D desk (anchors.ts), when it is on the screen
const anchored = (thing: "album" | "pocket"): DOMRect | undefined => {
  const r = anchors.get(thing);
  return r && onScreen(r) ? r : undefined;
};

// a beating ring on a thing, to be tapped
const tapOn = (r: DOMRect): Cue => {
  const c = centre(r);
  return { mark: "ring", at: r, from: c, to: c };
};

// on the 3D desk seen from afar, the album's pages are not there to show a step on: the album
// beats, to be come close to
const albumFromAfar = (): Cue | null => {
  const album = anchored("album");
  return album ? tapOn(album) : null;
};

// the sample sticker that wants to come off (its edge curls up now and then: album/tease.ts)
// the one chosen for this cue
const chosen: { id: string | null } = { id: null };

// a sticker really in sight: on the screen, and not under another leaf (what is at its middle is
// its own touch area)
const inSight = (el: Element): boolean => {
  const r = el.getBoundingClientRect();
  if (!onScreen(r)) return false;
  const c = centre(r);
  const top = document.elementFromPoint(c.x, c.y);
  return !!top && (el.contains(top) || top.closest("[data-grab]") === el);
};

const teased = (): Element | undefined => {
  const id = chosen.id;
  // the one chosen, while it is on the screen (the desk may have moved since)
  const now = id
    ? [...document.querySelectorAll(`[data-facing] [data-grab="${CSS.escape(id)}"]`)].find(inSight)
    : undefined;
  // the one nearest the middle of the screen: in the open, not in a corner's shadow
  const mid = { x: innerWidth / 2, y: innerHeight / 2 };
  const nearest = [...document.querySelectorAll("[data-facing] [data-grab]")]
    .filter(inSight)
    .map((el) => ({ el, c: centre(el.getBoundingClientRect()) }))
    .sort(
      (a, b) => Math.hypot(a.c.x - mid.x, a.c.y - mid.y) - Math.hypot(b.c.x - mid.x, b.c.y - mid.y),
    )[0];
  return now ?? nearest?.el;
};

// a finger on the screen: the chosen sticker is not curled again until it is lifted
const pressing: { down: boolean } = { down: false };

function cueOf(flow: TutorialFlow, stateId: string): Cue | null {
  if (stateId === "peel") {
    const el = teased();
    if (!el) return albumFromAfar();
    // chosen while it is in view; touched, it lies flat (PageCanvas) and curls again only once
    // let go
    if (!pressing.down) chosen.id = el.getAttribute("data-grab");
    if (!pressing.down) tease.set(chosen.id);
    const s = el.getBoundingClientRect();
    // the finger takes it by the edge that curls up (marked, turned with the sticker), and pulls
    // it off, away from the middle
    const mark = el.querySelector("[data-tease-grip]")?.getBoundingClientRect();
    const edge = mark ? { x: mark.left, y: mark.top } : centre(s);
    const c = centre(s);
    const out = Math.hypot(c.x - edge.x, c.y - edge.y) || 1;
    const to = { x: edge.x - ((c.x - edge.x) / out) * 70, y: edge.y - ((c.y - edge.y) / out) * 70 };
    return { mark: "none", at: s, from: edge, to };
  }
  if (stateId === "turn") {
    // the page on the right that is in view: its corner folds, as a page starting to turn
    const page = [...document.querySelectorAll("[data-facing]")]
      .map((el) => el.getBoundingClientRect())
      .filter((r) => r.width > 0 && r.right > 0 && r.left < innerWidth)
      .sort((a, b) => b.right - a.right)[0];
    if (!page) return albumFromAfar();
    const floor = innerHeight - 96;
    // its corner in view: the corner folds over
    if (page.right <= innerWidth && page.bottom <= floor) {
      const right = page.right - 3;
      const bottom = page.bottom - 3;
      const at = new DOMRect(right - 56, bottom - 56, 56, 56);
      return {
        mark: "dogear",
        at,
        from: { x: right - 14, y: bottom - 14 },
        to: { x: right - Math.min(200, page.width * 0.6), y: bottom - 40 },
      };
    }
    // its edge beyond the screen: the strip of it at the screen's edge lifts, where it is taken
    const top = Math.max(page.top, 0);
    const bottom = Math.min(page.bottom, floor);
    const at = new DOMRect(innerWidth - 30, top, 30, bottom - top);
    const y = top + (bottom - top) * 0.8;
    return {
      mark: "edge",
      at,
      from: { x: innerWidth - 10, y },
      to: { x: innerWidth - Math.min(220, innerWidth * 0.6), y: y - 20 },
    };
  }
  if (stateId === "create") {
    const b = visible(`nav [aria-label="${t.app.create.label}"]`);
    return b ? tapOn(b) : null;
  }
  if (stateId === "pocket" || (flow === "tutorial.received" && stateId === "place")) {
    // the 2D pocket, or the 3D desk's seen from afar
    const pocket = visible("[data-pocket]") ?? anchored("pocket");
    if (!pocket) return null;
    const paper = visible("[data-facing]");
    // no page in view (the 3D desk from afar): the pocket is tapped, to take one out of it
    if (!paper) return tapOn(pocket);
    // onto the lower part of the page, clear of what is stuck there already
    const to = { x: paper.left + paper.width * 0.5, y: paper.top + paper.height * 0.75 };
    return { mark: "ring", at: pocket, from: centre(pocket), to };
  }
  return null;
}

// The cue for a step: measured where it is on the screen, and again when the screen changes.
function Cue({ flow, stateId }: { readonly flow: TutorialFlow; readonly stateId: string }) {
  const place = (el: HTMLElement | null) => {
    if (!el) return undefined;
    const measure = () => {
      const c = cueOf(flow, stateId);
      el.hidden = c === null;
      if (!c) return;
      el.dataset.mark = c.mark;
      el.toggleAttribute("data-tap", c.from.x === c.to.x && c.from.y === c.to.y);
      const set = (name: string, v: number) => el.style.setProperty(name, `${v}px`);
      set("--mx", c.at.left);
      set("--my", c.at.top);
      set("--mw", c.at.width);
      set("--mh", c.at.height);
      set("--x0", c.from.x);
      set("--y0", c.from.y);
      set("--x1", c.to.x);
      set("--y1", c.to.y);
    };
    // the album and the desk lay out after this paints, and things come and go (a sticker flying
    // into the pocket, a page turning): measured again now and then
    const frame = requestAnimationFrame(measure);
    const again = setInterval(measure, 400);
    const stop = new AbortController();
    addEventListener("resize", measure, { signal: stop.signal });
    addEventListener("scroll", measure, { signal: stop.signal, capture: true });
    addEventListener("pointerdown", () => (pressing.down = true), {
      signal: stop.signal,
      capture: true,
    });
    const up = () => {
      pressing.down = false;
      measure();
    };
    addEventListener("pointerup", up, { signal: stop.signal, capture: true });
    addEventListener("pointercancel", up, { signal: stop.signal, capture: true });
    return () => {
      cancelAnimationFrame(frame);
      tease.set(null);
      chosen.id = null;
      clearInterval(again);
      stop.abort();
    };
  };
  return (
    <div ref={place} className={styles.cue} hidden>
      <span className={styles.mark} />
      {/* the finger: its tip on the point, shown only after a while of nothing done */}
      <span className={styles.finger}>
        <span className={styles.touch} />
        <Pointer className={styles.hand} aria-hidden="true" size={30} strokeWidth={1.5} />
      </span>
    </div>
  );
}

export function Tutorial() {
  const s = useSyncExternalStore(tutorial.subscribe, tutorial.get);
  if (!s || "done" in s) return null;
  const state = stateOf(s);
  if (!state) return null;

  if (state.id === "outro") {
    const card = t.tutorial[s.flow];
    return (
      <div className={styles.layer} data-card="">
        <section
          className={styles.card}
          role="dialog"
          aria-label={card.title}
          data-tutorial={`${s.flow}:${state.id}`}
        >
          <h2 className={styles.title}>{card.title}</h2>
          <p className={styles.text}>{card.text}</p>
          <button type="button" className={common.primary} onClick={tutorial.finish}>
            {card.go}
          </button>
        </section>
      </div>
    );
  }

  return (
    <div className={styles.layer} data-tutorial={`${s.flow}:${state.id}`}>
      {s.at > 0 && (
        // a tick for the step just done, popping and fading
        <span key={s.at} className={styles.done} role="img" aria-label={t.tutorial.done}>
          <Check aria-hidden="true" size={30} strokeWidth={3} />
        </span>
      )}
      <Cue key={`${s.flow}:${state.id}`} flow={s.flow} stateId={state.id} />
    </div>
  );
}
