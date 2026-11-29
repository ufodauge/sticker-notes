import { expect, test } from "@playwright/test";

test("?debug shows the debug menu, which can open every material", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("button", { name: "デバッグ", exact: true })).toHaveCount(0);
  await page.goto("/?debug");
  await page.getByRole("button", { name: "デバッグ", exact: true }).click();
  await page.getByRole("switch", { name: "素材をすべて使えるようにする" }).check();
  await page.keyboard.press("Escape");
  await page
    .getByRole("navigation")
    .getByRole("button", { name: "画像からステッカーを作る" })
    .click();
  await page.locator('input[type="file"]').setInputFiles("test/fixtures/sample.png");
  await expect(page.getByRole("radio", { name: /^箔/ })).toBeVisible();
  await page.keyboard.press("Escape");

  await page.goto("/");
  await page.getByRole("button", { name: "デバッグ", exact: true }).click();
  await page.getByRole("button", { name: "デバッグをやめる" }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "デバッグ", exact: true })).toHaveCount(0);
});

test("the debug flow view draws the flows, follows them, and makes events happen", async ({
  page,
}) => {
  await page.goto("/?debug");
  await page.getByRole("button", { name: "デバッグ", exact: true }).click();
  await page.getByRole("button", { name: "流れを見る" }).click();
  const panel = page.getByRole("complementary", { name: "流れを見る" });
  await expect(panel).toBeVisible();
  const exchange = panel.locator('[data-flow="exchange"]');
  await expect(exchange.locator("[data-current]")).toContainText("waiting");
  // someone's sticker arrives: the exchange moves on, the event is logged, the stamp is pressed
  await panel.getByRole("button", { name: "sticker.received" }).click();
  await expect(exchange.locator("[data-current]")).toContainText("received");
  await expect(
    panel.locator("ol[reversed] li").filter({ hasText: "sticker.received" }),
  ).toHaveCount(1);
  await expect(page.locator('[class*="stamp"]').first()).toBeVisible();
  // a tutorial is put at a state by clicking it
  await panel.locator('[data-flow="tutorial.start"]').getByRole("button", { name: /turn/ }).click();
  await expect(page.locator("[data-tutorial]")).toHaveAttribute(
    "data-tutorial",
    "tutorial.start:turn",
  );
  await panel.getByRole("button", { name: "流れを閉じる" }).click();
  await expect(panel).toHaveCount(0);
});

test("the debug menu's hour, month and sky light the stickers' shine", async ({ page }) => {
  await page.goto("/?debug");
  await page.getByRole("button", { name: "デバッグ", exact: true }).click();
  const glint = () =>
    page.evaluate(() => Number(document.documentElement.style.getPropertyValue("--glint")));
  await page.getByRole("combobox", { name: /^時刻/ }).selectOption("12");
  await page.getByRole("combobox", { name: /^月/ }).selectOption("6");
  const clear = await glint();
  await page.getByRole("combobox", { name: /^天気/ }).selectOption("rain");
  await expect.poll(glint).toBeLessThan(clear);
  await page.getByRole("combobox", { name: /^天気/ }).selectOption("clear");
  await expect.poll(glint).toBe(clear);
});
