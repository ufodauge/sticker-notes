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

// While a listed file loads, the room is not shown (only the album, on a plain desk): no drawn
// stand-in comes first to be swapped out. It is shown once the file is in.
test("the room is shown only once the manifest's files have loaded", async ({ page }) => {
  const held: { release: () => void } = { release: () => undefined };
  const gate = new Promise<void>((resolve) => {
    held.release = resolve;
  });
  await page.route("**/room/plant.glb", async (route) => {
    await gate;
    await route.continue();
  });
  await page.goto("/?room");
  const canvas = page.locator("canvas[data-engine]");
  await expect(canvas).toBeVisible();
  await page.waitForTimeout(1500);
  await expect(page.locator("[data-room-ready]")).toHaveCount(0);
  await expect(canvas).not.toHaveAttribute("data-room-assets", /\bplant\b/);
  held.release();
  await expect(page.locator("[data-room-ready]")).toHaveCount(1, { timeout: 15_000 });
  await expect(canvas).toHaveAttribute("data-room-assets", /\bplant\b/);
});

test("a listed file that fails: the room is shown with the drawn thing", async ({ page }) => {
  await page.route("**/room/plant.glb", (route) => route.fulfill({ status: 404 }));
  await page.goto("/?room");
  await expect(page.locator("[data-room-ready]")).toHaveCount(1, { timeout: 15_000 });
  await expect(page.locator("canvas[data-engine]")).not.toHaveAttribute(
    "data-room-assets",
    /\bplant\b/,
  );
});
