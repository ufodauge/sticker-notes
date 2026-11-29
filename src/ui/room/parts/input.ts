import * as THREE from "three";
import { DESK, DESK_RECT } from "../layout.ts";
import { fromDesk, type DeskStickers } from "../room-stickers.ts";
import type { CameraRig } from "./camera.ts";
import type { Desk } from "./desk.ts";
import type { Furniture } from "./furniture.ts";

// Pointing at the desk. A drag slides the view along the desk (the point of the desk under the
// finger, or the mouse, stays under it; two fingers are the controls' pinch); a sticker stuck on
// the desk dragged slides over it; while editing, things dragged move across the grid. A tap
// (a click, so that what it opens is not hit by the click itself): a spine lays its album open
// (the blank one begins a new album); the open album is come close to; the drawer's front pulls
// it out or pushes it in, a tap into it opens it; the laptop opens or shuts; the pocket opens.

export type InputHooks = {
  readonly onAlbum?: () => void;
  readonly onSpine?: (albumId: string) => void;
  readonly onNewAlbum?: () => void;
  readonly onDrawer?: () => void;
  readonly onPocket?: () => void;
  readonly onDeskSticker?: (placementId: string | null) => void;
  readonly onDeskMoved?: (
    placementId: string,
    at: { readonly u: number; readonly v: number },
  ) => void;
};

export type Input = {
  // the point of the desk's top under a point of the screen
  readonly deskAt: (x: number, y: number) => THREE.Vector3 | null;
  readonly dispose: () => void;
};

export function createInput(o: {
  readonly dom: HTMLElement;
  readonly scene: THREE.Scene;
  readonly rig: CameraRig;
  readonly desk: Desk;
  readonly furniture: Furniture;
  readonly deskStickers: DeskStickers;
  readonly hooks: InputHooks;
  // things are being moved about
  readonly editing: () => boolean;
  // the room is shown (until then, only the album is seen and nothing is touched)
  readonly shown: () => boolean;
  // the open album lies on the desk (not on its way to or from the stand)
  readonly lying: () => boolean;
  // something changed (`shadows`: something that casts them moved)
  readonly changed: (shadows?: boolean) => void;
}): Input {
  const { dom, rig, desk, furniture, deskStickers, hooks } = o;
  const ray = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const deskPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -DESK.top);
  const pick = (e: { readonly clientX: number; readonly clientY: number }) => {
    const r = dom.getBoundingClientRect();
    pointer.set(
      ((e.clientX - r.left) / r.width) * 2 - 1,
      -((e.clientY - r.top) / r.height) * 2 + 1,
    );
    ray.setFromCamera(pointer, rig.camera);
  };
  const owner = (x: THREE.Object3D | null): THREE.Object3D | null =>
    x === null
      ? null
      : x.userData.item ||
          x.userData.album !== undefined ||
          x.userData.thing ||
          x.userData.deskSticker
        ? x
        : owner(x.parent);
  const seen = (x: THREE.Object3D | null): boolean => x === null || (x.visible && seen(x.parent));
  // the thing under the pointer: the nearest solid thing seen there (nothing behind it)
  const hitThing = (): THREE.Object3D | null => {
    const near = ray
      .intersectObjects(o.scene.children, true)
      .find((h) => h.object instanceof THREE.Mesh && seen(h.object));
    return near ? owner(near.object) : null;
  };
  const deskAt = (x: number, y: number): THREE.Vector3 | null => {
    pick({ clientX: x, clientY: y });
    return ray.ray.intersectPlane(deskPlane, new THREE.Vector3());
  };
  const drag = {
    id: null as string | null,
    from: { x: 0, y: 0 },
    moved: false,
    down: false,
    dragged: false,
    // a sticker on the desk being slid (its placement), and the grab's distance from its centre
    sticker: null as string | null,
    grab: { x: 0, z: 0 },
  };
  const pointers = new Map<number, { x: number; y: number }>();
  const pan: { anchor: THREE.Vector3 | null } = { anchor: null };
  const anchorPan = () => {
    const [only] = pointers.size === 1 ? [...pointers.values()] : [];
    pan.anchor =
      only && !drag.id && !drag.sticker && !rig.close() && o.shown()
        ? deskAt(only.x, only.y)
        : null;
  };
  const far = (e: { readonly clientX: number; readonly clientY: number }, by: number) =>
    Math.hypot(e.clientX - drag.from.x, e.clientY - drag.from.y) > by;

  const onDown = (e: PointerEvent) => {
    if (rig.close() || !o.shown()) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    pick(e);
    drag.from = { x: e.clientX, y: e.clientY };
    drag.moved = false;
    drag.down = true;
    drag.dragged = false;
    const hit = hitThing();
    drag.id =
      o.editing() && hit && typeof hit.userData.item === "string" ? hit.userData.item : null;
    const stuck = hit?.userData.deskSticker;
    drag.sticker = !o.editing() && typeof stuck === "string" ? stuck : null;
    if (drag.sticker) {
      const at = deskAt(e.clientX, e.clientY);
      const now = deskStickers.where(drag.sticker);
      drag.grab = at && now ? { x: now.x - at.x, z: now.z - at.z } : { x: 0, z: 0 };
    }
    rig.controls.enabled = drag.id === null && drag.sticker === null;
    anchorPan();
  };
  const onMove = (e: PointerEvent) => {
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pan.anchor && pointers.size === 1 && !rig.close()) {
      const at = deskAt(e.clientX, e.clientY);
      if (at) rig.slide(pan.anchor.clone().sub(at).setY(0));
    }
    if (drag.sticker) {
      if (far(e, 4)) drag.moved = true;
      const at = drag.moved ? deskAt(e.clientX, e.clientY) : null;
      if (at) {
        deskStickers.slide(drag.sticker, at.x + drag.grab.x, at.z + drag.grab.z);
        o.changed();
      }
      return;
    }
    if (!drag.id) return;
    if (far(e, 4)) drag.moved = true;
    const at = deskAt(e.clientX, e.clientY);
    if (at && furniture.moveTo(drag.id, at)) o.changed(true);
  };
  const onUp = (e: PointerEvent) => {
    pointers.delete(e.pointerId);
    anchorPan();
    // only a press that began on the desk (not on the controls or an overlay above it)
    if (!drag.down) return;
    drag.down = false;
    drag.dragged = (drag.id !== null || drag.sticker !== null) && drag.moved;
    // a sticker slid across the desk is let go where it lies: saved
    const slid = drag.sticker && drag.moved ? deskStickers.where(drag.sticker) : null;
    if (drag.sticker && slid)
      hooks.onDeskMoved?.(drag.sticker, fromDesk(DESK_RECT, slid.x, slid.z));
    drag.id = null;
    drag.sticker = null;
    rig.controls.enabled = !rig.close();
  };
  // while things are being moved, taps only move them
  const onTap = (e: MouseEvent) => {
    if (rig.close() || drag.dragged || !o.shown() || far(e, 6)) return;
    pick(e);
    const hit = hitThing();
    const tapped = typeof hit?.userData.deskSticker === "string" ? hit.userData.deskSticker : null;
    if (!o.editing()) hooks.onDeskSticker?.(tapped);
    if (!hit || tapped || o.editing()) return;
    if (typeof hit.userData.album === "string") {
      hooks.onSpine?.(hit.userData.album);
      return;
    }
    if (hit.userData.thing === "new-album") {
      hooks.onNewAlbum?.();
      return;
    }
    if (hit.userData.thing === "drawer-front") desk.drawer.setOpen(!desk.drawer.open());
    if (hit.userData.thing === "drawer-inside") {
      if (desk.drawer.open()) hooks.onDrawer?.();
      else desk.drawer.setOpen(true);
    }
    const kind = furniture.kindOf(hit.userData.item);
    if (kind === "laptop") furniture.toggleLid();
    if (kind === "pocket") hooks.onPocket?.();
    if (kind === "album" && o.lying()) hooks.onAlbum?.();
    o.changed();
  };
  const stop = new AbortController();
  dom.addEventListener("pointerdown", onDown, { signal: stop.signal });
  dom.addEventListener("click", onTap, { signal: stop.signal });
  addEventListener("pointermove", onMove, { signal: stop.signal });
  addEventListener("pointerup", onUp, { signal: stop.signal });
  addEventListener("pointercancel", onUp, { signal: stop.signal });
  return { deskAt, dispose: () => stop.abort() };
}
