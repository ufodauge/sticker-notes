import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { keepAppUpdated } from "./data/app-update.ts";
import { listenForStickerLinks } from "./data/inbox.ts";
import "./index.css";
import { Desk } from "./ui/Desk.tsx";
import { chooseDesk } from "./ui/desk-choice.ts";
import { listenForPrint } from "./ui/print-mode.ts";
import { listenForShine } from "./ui/shine.ts";
import { startDebug } from "./ui/debug.ts";
import { followClock } from "./ui/scene/clock.ts";
import { startTutorial } from "./ui/tutorial/tutorial-store.ts";
import { react } from "./ui/reactions.ts";
import { FRAGMENT_PREFIX } from "./core/payload.ts";
import { DEBUG_BUILD } from "./ui/debug-build.ts";
import { reportReceived } from "./ui/received.ts";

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
if (DEBUG_BUILD) void startDebug();
import.meta.hot?.dispose(() => links.abort());

const root = document.getElementById("root");
if (root) {
  createRoot(root).render(
    <StrictMode>
      <Desk />
    </StrictMode>,
  );
}
