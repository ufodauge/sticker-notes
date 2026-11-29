import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { keepAppUpdated } from "./data/app-update.ts";
import { listenForStickerLinks } from "./data/inbox.ts";
import "./index.css";
import { DeskSwitch } from "./ui/app/DeskSwitch.tsx";
import { chooseDesk } from "./ui/app/desk-choice.ts";
import { listenForPrint } from "./ui/app/print-mode.ts";
import { listenForShine } from "./ui/shared/shine.ts";
import { startDebug } from "./ui/debug/debug.ts";
import { followClock } from "./ui/shared/clock.ts";
import { startTutorial } from "./ui/tutorial/tutorial-store.ts";
import { react } from "./ui/app/reactions.ts";
import { FRAGMENT_PREFIX } from "./core/payload.ts";
import { reportReceived } from "./ui/app/received.ts";

// a first visit may come by someone's shared sticker: its tutorial is another one
const arrivedByLink = location.hash.startsWith(`#${FRAGMENT_PREFIX}`);
const links = new AbortController();
keepAppUpdated(links.signal);
listenForStickerLinks(reportReceived, links.signal);
listenForPrint(links.signal);
listenForShine(links.signal);
followClock(links.signal);
startTutorial(arrivedByLink);
react(links.signal);
// the 3D desk, or the flat one where the room cannot be drawn well (`?room`, `?flat` choose)
chooseDesk(location.search);
if (__DEBUG__) void startDebug();
import.meta.hot?.dispose(() => links.abort());

const root = document.getElementById("root");
if (root) {
  createRoot(root).render(
    <StrictMode>
      <DeskSwitch />
    </StrictMode>,
  );
}
