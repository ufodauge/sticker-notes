import type { SettingValue } from "../../../data/settings.ts";
import { settings } from "../../../data/settings.ts";
import { createStore } from "../../shared/store.ts";

const REMIND_EVERY = 10;

type Mark = SettingValue<"backup"> | null;
const store = createStore<Mark>(null);
// read from the settings when first looked at
const loading = { started: false };

export const backupMarkCache = {
  subscribe: (l: () => void): (() => void) => {
    const stop = store.subscribe(l);
    if (!loading.started) {
      loading.started = true;
      void settings
        .get("backup")
        .catch(() => null)
        .then(store.set);
    }
    return stop;
  },
  get: store.get,
  set: store.set,
};

export function backupDue(receivedCount: number, mark: Mark): boolean {
  return receivedCount - (mark?.receivedCount ?? 0) >= REMIND_EVERY;
}
