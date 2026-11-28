// What the tutorial points at that is not in the page's DOM: the 3D desk's things (the album, the
// pocket), drawn on a canvas. The desk tells where each is on the screen (projected from the
// scene), or null while it is not to be pointed at; the cues ask each time they are measured.

type Thing = "album" | "pocket";
type Where = () => DOMRect | null;

const found = new Map<Thing, Where>();

export const anchors = {
  // the desk says where a thing is; the returned function takes it back
  set: (thing: Thing, where: Where): (() => void) => {
    found.set(thing, where);
    return () => {
      if (found.get(thing) === where) found.delete(thing);
    };
  },
  get: (thing: Thing): DOMRect | null => found.get(thing)?.() ?? null,
};
