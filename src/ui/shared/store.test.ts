import { expect, test, vi } from "vite-plus/test";
import { createStore } from "./store.ts";

test("a store holds its value until it is set, and tells its listeners", () => {
  const store = createStore<{ n: number }>({ n: 1 });
  const heard = vi.fn(() => store.get().n);
  store.subscribe(heard);
  expect(store.get()).toEqual({ n: 1 });
  store.set({ n: 2 });
  expect(store.get()).toEqual({ n: 2 });
  expect(heard).toHaveBeenCalledTimes(1);
  // the listener already reads the new value
  expect(heard).toHaveReturnedWith(2);
});

test("setting the value it already holds tells no one", () => {
  const same = { n: 1 };
  const store = createStore(same);
  const heard = vi.fn();
  store.subscribe(heard);
  store.set(same);
  expect(heard).not.toHaveBeenCalled();
  // an equal but new value is a change
  store.set({ n: 1 });
  expect(heard).toHaveBeenCalledTimes(1);
});

test("a listener that has unsubscribed is no longer told", () => {
  const store = createStore<string | null>(null);
  const a = vi.fn();
  const b = vi.fn();
  const stopA = store.subscribe(a);
  store.subscribe(b);
  stopA();
  store.set("x");
  expect(a).not.toHaveBeenCalled();
  expect(b).toHaveBeenCalledTimes(1);
});

test("each store keeps its own value and listeners", () => {
  const one = createStore(0);
  const two = createStore(0);
  const heard = vi.fn();
  two.subscribe(heard);
  one.set(5);
  expect(two.get()).toBe(0);
  expect(heard).not.toHaveBeenCalled();
});
