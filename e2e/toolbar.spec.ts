import { expect, test } from "@playwright/test";

test("on a phone the actions sit at the bottom", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "操作" });
  const box = await nav.boundingBox();
  expect((box?.y ?? 0) + (box?.height ?? 0)).toBeGreaterThan(800 - 4);
  await page.setViewportSize({ width: 1100, height: 800 });
  const wide = await nav.boundingBox();
  expect(wide?.y ?? 999).toBeLessThan(40);
});

test("palette files are saved from the … menu", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "メニュー" }).click();
  await page.getByText("パレット", { exact: true }).click();
  await page.getByRole("button", { name: "PICO-8 を保存" }).click();
  const menu = page.getByRole("menu");
  await expect(menu.getByRole("menuitem")).toHaveCount(2);
  const gpl = page.waitForEvent("download");
  await menu.getByRole("menuitem", { name: /\.gpl/ }).click();
  expect((await gpl).suggestedFilename()).toBe("sticker-palette-00-pico-8.gpl");
  await expect(menu).toBeHidden();
  await page.getByRole("button", { name: "PICO-8 を保存" }).click();
  const png = page.waitForEvent("download");
  await page.getByRole("menu").getByRole("menuitem", { name: /PNG/ }).click();
  expect((await png).suggestedFilename()).toBe("sticker-palette-00-pico-8.png");
});
