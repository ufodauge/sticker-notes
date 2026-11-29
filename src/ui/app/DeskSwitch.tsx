import { lazy, Suspense, useSyncExternalStore } from "react";
import { FlatDesk } from "../desk2d/FlatDesk.tsx";
import { deskChoice } from "./desk-choice.ts";

// the room and three.js come in their own chunk, loaded only for the room
const Room3D = lazy(() => import("../room/Room3D.tsx").then((m) => ({ default: m.Room3D })));

// The album's desk: the 3D room, or the flat 2D desk where the room cannot be drawn well
// (desk-choice.ts). The room found too slow gives way to the flat desk there and then.
export function DeskSwitch() {
  const desk = useSyncExternalStore(deskChoice.subscribe, deskChoice.get);
  if (desk === null) return null;
  if (desk === "flat") return <FlatDesk />;
  return (
    <Suspense fallback={null}>
      <Room3D steady={deskChoice.forced()} onTooSlow={deskChoice.tooSlow} />
    </Suspense>
  );
}
