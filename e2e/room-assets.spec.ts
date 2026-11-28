import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

// The 3D desk (`?room`, debug builds) takes designers' files in place of the drawn things: every
// file the manifest lists (public/room/, made by `vp run gen:room`) loads, and nothing breaks.
const listed = Object.keys(
  (JSON.parse(readFileSync("public/room/manifest.json", "utf8")) as { files: object }).files,
);

test("?room loads the files the manifest lists, without page errors", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/?room");
  const canvas = page.locator("canvas[data-engine]");
  await expect(canvas).toBeVisible();
  await expect
    .poll(
      async () => ((await canvas.getAttribute("data-room-assets")) ?? "").split(" ").toSorted(),
      {
        timeout: 20_000,
      },
    )
    .toEqual(listed.toSorted());
  expect(errors).toEqual([]);
});
