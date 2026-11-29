import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { createLoop } from "./loop.ts";

// frames are timers of 16 ms here (Node has no requestAnimationFrame)
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("requestAnimationFrame", (f: () => void) => setTimeout(f, 16));
  vi.stubGlobal("cancelAnimationFrame", (id: ReturnType<typeof setTimeout>) => clearTimeout(id));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const loopWith = (o: { moving?: () => boolean; hold?: () => number; warmMs?: number } = {}) => {
  const drawn = { n: 0 };
  const loop = createLoop({
    step: () => o.moving?.() ?? false,
    draw: () => {
      drawn.n += 1;
    },
    hold: o.hold ?? (() => 0),
    warmMs: o.warmMs ?? 0,
  });
  return { loop, drawn };
};

test("still, nothing is drawn after the first frame", () => {
  const { loop, drawn } = loopWith();
  vi.advanceTimersByTime(2000);
  expect(drawn.n).toBe(1);
  expect(loop.frames()).toBe(1);
  loop.dispose();
});

test("a change is drawn once, on the next frame", () => {
  const { loop, drawn } = loopWith();
  vi.advanceTimersByTime(100);
  loop.invalidate();
  loop.invalidate();
  vi.advanceTimersByTime(100);
  expect(drawn.n).toBe(2);
  loop.dispose();
});

test("while something moves, every frame is drawn; then none", () => {
  const until = { t: 0 };
  const { loop, drawn } = loopWith({ moving: () => Date.now() < until.t });
  vi.advanceTimersByTime(100);
  until.t = Date.now() + 500;
  loop.invalidate();
  vi.advanceTimersByTime(2000);
  // about 500 ms of 16 ms frames
  expect(drawn.n).toBeGreaterThan(25);
  expect(drawn.n).toBeLessThan(40);
  const after = drawn.n;
  vi.advanceTimersByTime(2000);
  expect(drawn.n).toBe(after);
  loop.dispose();
});

test("at first every frame is drawn (the warm-up), and counted for fps", () => {
  const { loop, drawn } = loopWith({ warmMs: 1000 });
  vi.advanceTimersByTime(1000);
  expect(drawn.n).toBeGreaterThan(50);
  expect(loop.fps()).toBeGreaterThan(50);
  vi.advanceTimersByTime(2000);
  expect(loop.fps()).toBe(0);
  loop.dispose();
});

test("held, changes are drawn at most once in the hold", () => {
  const { loop, drawn } = loopWith({ hold: () => 1000 });
  vi.advanceTimersByTime(1100);
  const before = drawn.n;
  Array.from({ length: 10 }).forEach(() => {
    loop.invalidate();
    vi.advanceTimersByTime(50);
  });
  // ten changes over half a second: one frame
  vi.advanceTimersByTime(1000);
  expect(drawn.n - before).toBe(1);
  loop.dispose();
});

test("disposed, nothing more is drawn", () => {
  const { loop, drawn } = loopWith();
  loop.dispose();
  loop.invalidate();
  vi.advanceTimersByTime(500);
  expect(drawn.n).toBe(0);
});
