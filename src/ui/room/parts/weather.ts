import * as THREE from "three";
import type { Weather } from "../../../core/daylight.ts";
import { ROOM, WINDOW } from "../layout.ts";

// The weather outside: rain or snow falling, seen through the window. While it falls the room is
// drawn every frame; clear or cloudy, nothing moves out there.

export type RoomWeather = {
  readonly set: (w: Weather) => void;
  // a step of the fall; true while something falls
  readonly update: (dt: number) => boolean;
};

export function createWeather(scene: THREE.Scene, light: boolean): RoomWeather {
  const count = light ? 300 : 900;
  const fallPos = new Float32Array(count * 3);
  Array.from({ length: count }, (_, i) => i).forEach((i) => {
    fallPos[i * 3] = WINDOW.x + (Math.random() - 0.5) * 6;
    fallPos[i * 3 + 1] = Math.random() * 4;
    fallPos[i * 3 + 2] = ROOM.wallZ - 0.3 - Math.random() * 2;
  });
  const fallGeo = new THREE.BufferGeometry();
  fallGeo.setAttribute("position", new THREE.BufferAttribute(fallPos, 3));
  const fallMat = new THREE.PointsMaterial({
    color: "#cfe0f0",
    size: 0.025,
    transparent: true,
    opacity: 0.8,
  });
  const fall = new THREE.Points(fallGeo, fallMat);
  fall.visible = false;
  scene.add(fall);
  // rain falls in streaks: each drop a short line
  const streakPos = new Float32Array(count * 6);
  const streakGeo = new THREE.BufferGeometry();
  streakGeo.setAttribute("position", new THREE.BufferAttribute(streakPos, 3));
  const streaks = new THREE.LineSegments(
    streakGeo,
    new THREE.LineBasicMaterial({ color: "#9fb4c8", transparent: true, opacity: 0.55 }),
  );
  streaks.visible = false;
  scene.add(streaks);
  const now = { weather: "clear" as Weather };

  return {
    set: (w) => {
      now.weather = w;
      fall.visible = w === "snow";
      streaks.visible = w === "rain";
      fallMat.size = w === "snow" ? 0.05 : 0.02;
      fallMat.color.set(w === "snow" ? "#ffffff" : "#bcd0e4");
    },
    update: (dt) => {
      if (!fall.visible && !streaks.visible) return false;
      const snow = now.weather === "snow";
      const speed = snow ? 0.3 : 3;
      Array.from({ length: count }, (_, i) => i).forEach((i) => {
        const y = (fallPos[i * 3 + 1] ?? 0) - speed * dt;
        fallPos[i * 3 + 1] = y < 0 ? 4 : y;
        if (snow) fallPos[i * 3] = (fallPos[i * 3] ?? 0) + Math.sin(y * 3 + i) * 0.002;
      });
      fallGeo.getAttribute("position").needsUpdate = true;
      if (streaks.visible) {
        Array.from({ length: count }, (_, i) => i).forEach((i) => {
          const x = fallPos[i * 3] ?? 0;
          const y = fallPos[i * 3 + 1] ?? 0;
          const z = fallPos[i * 3 + 2] ?? 0;
          streakPos.set([x, y, z, x + 0.01, y + 0.12, z], i * 6);
        });
        streakGeo.getAttribute("position").needsUpdate = true;
      }
      return true;
    },
  };
}
