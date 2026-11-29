import { Shuffle } from "lucide-react";
import { useSyncExternalStore } from "react";
import { WEATHERS } from "../../../core/daylight.ts";
import { madeUpSticker } from "../../../core/made-up.ts";
import { encodeBody, encodeFragment } from "../../../core/payload.ts";
import { hashStore } from "../../../data/location-hash.ts";
import { daylight } from "../../scene/clock.ts";
import { flowPanel } from "../../flows/flow-panel.ts";
import common from "../../common.module.css";
import { debug } from "../../debug.ts";
import { Dialog } from "../../Dialog.tsx";
import { useCloseDialog } from "../../dialog-context.ts";
import { debugText } from "../../messages.ts";
import styles from "./DebugDialog.module.css";

export function DebugDialog({ onClose }: { readonly onClose: () => void }) {
  const state = useSyncExternalStore(debug.subscribe, debug.get);
  return (
    <Dialog label={debugText.dialog} onClose={onClose}>
      <div className={styles.body}>
        <Simulate />
        <OpenFlows />
        <Light />
        <label className={styles.switch}>
          <span>{debugText.unlockAll}</span>
          <input
            type="checkbox"
            role="switch"
            checked={state.unlockAll}
            onChange={(e) => debug.setUnlockAll(e.currentTarget.checked)}
          />
        </label>
        <button type="button" className={common.button} onClick={debug.turnOff}>
          {debugText.off}
        </button>
      </div>
    </Dialog>
  );
}

// Someone else's sticker arrives, as by a link: the whole receiving side of an exchange plays,
// and the giver counts as a new person.
function Simulate() {
  const close = useCloseDialog();
  return (
    <div className={styles.simulate}>
      <button
        type="button"
        className={common.primary}
        onClick={() => {
          close();
          const seed = Math.floor(Math.random() * 2 ** 31);
          hashStore.open(encodeFragment(encodeBody(madeUpSticker(seed))));
        }}
      >
        <Shuffle aria-hidden="true" size={18} strokeWidth={1.5} />
        {debugText.simulate}
      </button>
      <p className={common.muted}>{debugText.simulateHint}</p>
    </div>
  );
}

// Looks at the desk at another hour, in another month, under another sky (the app itself only
// ever follows the clock, under a clear sky): the room's light and the stickers' shine alike.
function Light() {
  const shifted = useSyncExternalStore(daylight.shifts.subscribe, daylight.shifts.get);
  return (
    <>
      <label className={styles.switch}>
        <span>{debugText.hour}</span>
        <select
          value={shifted.minutes === null ? "" : String(shifted.minutes / 60)}
          onChange={(e) => {
            const v = e.currentTarget.value;
            daylight.shift({ minutes: v === "" ? null : Number(v) * 60 });
          }}
        >
          <option value="">{debugText.hourClock}</option>
          {Array.from({ length: 24 }, (_, h) => (
            <option key={h} value={h}>
              {debugText.hourAt(h)}
            </option>
          ))}
        </select>
      </label>
      <label className={styles.switch}>
        <span>{debugText.month}</span>
        <select
          value={shifted.month === null ? "" : String(shifted.month)}
          onChange={(e) => {
            const v = e.currentTarget.value;
            daylight.shift({ month: v === "" ? null : Number(v) });
          }}
        >
          <option value="">{debugText.monthClock}</option>
          {Array.from({ length: 12 }, (_, i) => (
            <option key={i} value={i + 1}>
              {debugText.monthAt(i + 1)}
            </option>
          ))}
        </select>
      </label>
      <label className={styles.switch}>
        <span>{debugText.weather}</span>
        <select
          value={shifted.weather ?? "clear"}
          onChange={(e) => {
            const w = WEATHERS.find((x) => x === e.currentTarget.value);
            daylight.shift({ weather: w === "clear" ? null : (w ?? null) });
          }}
        >
          {WEATHERS.map((w) => (
            <option key={w} value={w}>
              {debugText.weathers[w]}
            </option>
          ))}
        </select>
      </label>
    </>
  );
}

// The album's flows, their states and events, over the running app.
function OpenFlows() {
  const close = useCloseDialog();
  return (
    <button
      type="button"
      className={common.button}
      onClick={() => {
        flowPanel.toggle(true);
        close();
      }}
    >
      {debugText.flows}
    </button>
  );
}
