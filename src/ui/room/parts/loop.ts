// The 3D desk's drawing loop, drawing only when something changed or moves (a phone's battery):
// `invalidate` asks for a frame; a frame runs `step` (the parts' animations: true while one is
// under way, and the loop goes on to the next frame) and draws. Nothing changed and nothing
// moving, no frame is asked of the browser at all. For its first `warmMs` it draws every frame
// whatever happens (the loading view's reveal, and the measure of a weak device: `fps`).

export type Loop = {
  // something changed: draw it (on the next frame; while `hold` says so, a little later)
  readonly invalidate: () => void;
  // frames drawn since the start (debug: an idle desk draws none)
  readonly frames: () => number;
  // frames drawn over the last second
  readonly fps: () => number;
  readonly dispose: () => void;
};

export function createLoop(o: {
  // one frame's animations (seconds since the last frame, and now): true while any goes on
  readonly step: (dt: number, now: number) => boolean;
  readonly draw: () => void;
  // the least time between two frames drawn for a change alone (not for an animation)
  readonly hold: () => number;
  readonly warmMs: number;
}): Loop {
  const s = {
    frame: 0,
    timer: 0 as ReturnType<typeof setTimeout> | 0,
    dirty: true,
    last: 0,
    drawn: 0,
    count: 0,
    recent: [] as number[],
    start: performance.now(),
    stopped: false,
  };
  const ask = () => {
    if (s.frame || s.stopped) return;
    if (s.timer) clearTimeout(s.timer);
    s.timer = 0;
    s.frame = requestAnimationFrame(tick);
  };
  const tick = () => {
    s.frame = 0;
    const now = performance.now();
    // a frame after a rest steps as one frame (the eases would jump otherwise)
    const dt = s.last > 0 && now - s.last < 100 ? (now - s.last) / 1000 : 1 / 60;
    s.last = now;
    const moving = o.step(dt, now);
    const warm = now - s.start < o.warmMs;
    const wait = o.hold() - (now - s.drawn);
    if (moving || warm || (s.dirty && wait <= 0)) {
      o.draw();
      s.dirty = false;
      s.drawn = now;
      s.count += 1;
      s.recent = [...s.recent.filter((t) => now - t < 1000), now];
    }
    if (moving || warm) ask();
    else if (s.dirty) s.timer = setTimeout(ask, Math.max(0, wait));
    else s.last = 0;
  };
  ask();
  return {
    invalidate: () => {
      s.dirty = true;
      ask();
    },
    frames: () => s.count,
    fps: () => s.recent.filter((t) => performance.now() - t < 1000).length,
    dispose: () => {
      s.stopped = true;
      cancelAnimationFrame(s.frame);
      if (s.timer) clearTimeout(s.timer);
    },
  };
}
