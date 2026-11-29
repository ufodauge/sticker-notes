import { expect, test, type Page } from "@playwright/test";
import { edgeOf, fragmentOf, pocketButton, turnPage } from "./helpers.ts";

// The first time through, as a new visitor meets it (the other tests skip it), on the flat desk
// (e2e/room.spec.ts has it on the 3D one).
test.use({
  storageState: {
    cookies: [],
    origins: [
      {
        origin: `http://localhost:${process.env.E2E_PORT ?? 4173}`,
        localStorage: [{ name: "sticker-notes:flat-desk", value: "1" }],
      },
    ],
  },
});

const caption = (page: Page) => page.locator("[data-tutorial]");

// what is saved of the tutorial (a reload right after closing it must not lose that)
const savedTutorial = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<unknown>((resolve) => {
        const open = indexedDB.open("sticker-notes");
        open.onsuccess = () => {
          const req = open.result.transaction("settings").objectStore("settings").get("tutorial");
          req.onsuccess = () => {
            resolve((req.result as { value?: unknown } | undefined)?.value ?? null);
            open.result.close();
          };
        };
      }),
  );

test("a first visit learns on the samples: peel, stick, turn, make one, show its QR", async ({
  page,
}) => {
  await page.goto("/");
  // no words: it begins at once, one sample sticker's edge curling up now and then, as if it would come off
  await expect(caption(page)).toHaveAttribute("data-tutorial", "tutorial.start:peel");
  await expect(page.locator("[data-teased]")).toHaveCount(1);
  const samples = page.locator("[data-facing]").getByRole("button", { name: "X @sticker_notes" });
  await expect(samples).toHaveCount(2);

  // peeled by its edge, and put down on the desk above the book
  const sticker = samples.first();
  const edge = await edgeOf(sticker);
  const book = await page.locator("[data-open]").boundingBox();
  if (!book) throw new Error("no book");
  await page.mouse.move(edge.x, edge.y);
  await page.mouse.down();
  await page.mouse.move(edge.x - 20, edge.y - 30, { steps: 6 });
  await expect(caption(page)).toHaveAttribute("data-tutorial", "tutorial.start:place");
  await page.mouse.move(60, Math.max(40, book.y - 40), { steps: 8 });
  await page.mouse.up();
  await expect(caption(page)).toHaveAttribute("data-tutorial", "tutorial.start:turn");

  // the next page has one more sample waiting
  await turnPage(page, 1);
  await expect(
    page.locator("[data-facing]").getByRole("button", { name: "X @sticker_notes" }),
  ).toHaveCount(1);
  await expect(caption(page)).toHaveAttribute("data-tutorial", "tutorial.start:create");
  await expect(caption(page).getByLabel("できた")).toHaveCount(1);

  // one's own, in one tap: the picture chosen is the sticker (no choosing)
  await page
    .getByRole("navigation")
    .getByRole("button", { name: "画像からステッカーを作る" })
    .click();
  await expect(caption(page)).toHaveAttribute("data-tutorial", "tutorial.start:making");
  await page.locator('input[type="file"]').setInputFiles("test/fixtures/sample.png");
  await expect(page.getByRole("img", { name: "作成中のステッカー" })).toHaveCount(0);

  // it goes straight on the page, and beats there: shown to a friend, it is an exchange. Nothing
  // made up arrives from anyone (the pocket stays empty)
  await expect(page.getByRole("dialog", { name: "交換用のQR" })).toHaveCount(0);
  const own = page.getByRole("button", { name: "シール", exact: true });
  await expect(own).toBeVisible();
  await expect(caption(page)).toHaveAttribute("data-tutorial", "tutorial.start:give");
  await expect(page.locator('[data-tutorial] [data-mark="ring"]')).toBeVisible();
  await expect(pocketButton(page)).toHaveAccessibleName("ポケット(0枚)");
  await own.click();
  // chosen, its bar's QR button is what beats now
  const showQr = page.getByRole("toolbar").getByRole("button", { name: "交換用のQR" });
  await expect(showQr).toBeVisible();
  await showQr.click();
  const qr = page.getByRole("dialog", { name: "交換用のQR" });
  await expect(qr).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(qr).toHaveCount(0);
  await expect(caption(page)).toHaveAttribute("data-tutorial", "tutorial.start:outro");
  await page
    .getByRole("dialog", { name: "シールの交換" })
    .getByRole("button", { name: "閉じる", exact: true })
    .click();
  await expect(caption(page)).toHaveCount(0);
  await expect.poll(() => savedTutorial(page)).toEqual({ done: true });
  await page.reload();
  await expect(caption(page)).toHaveCount(0);
  // the samples are no one's: they count no person
  await expect(
    page.locator("[data-facing]").getByRole("button", { name: "X @sticker_notes" }),
  ).not.toHaveCount(0);
});

test("making may be declined: with nothing of one's own to show, the last card", async ({
  page,
}) => {
  await page.goto("/?debug");
  await expect(caption(page)).toHaveAttribute("data-tutorial", "tutorial.start:peel");
  // straight to the step of making one (the debug flow view puts a tutorial at a state)
  await page.getByRole("button", { name: "デバッグ", exact: true }).click();
  await page.getByRole("button", { name: "流れを見る" }).click();
  const panel = page.getByRole("complementary", { name: "流れを見る" });
  await panel
    .locator('[data-flow="tutorial.start"]')
    .getByRole("button", { name: /^create/ })
    .click();
  await panel.getByRole("button", { name: "流れを閉じる" }).click();
  await page
    .getByRole("navigation")
    .getByRole("button", { name: "画像からステッカーを作る" })
    .click();
  await expect(caption(page)).toHaveAttribute("data-tutorial", "tutorial.start:making");
  await page.keyboard.press("Escape");
  await expect(caption(page)).toHaveAttribute("data-tutorial", "tutorial.start:outro");
  await expect(pocketButton(page)).toHaveAccessibleName("ポケット(0枚)");
});

test("brought by a shared sticker: stick it from the pocket, then make one to give back", async ({
  page,
}) => {
  await page.goto(`/${fragmentOf("slime")}`);
  await expect(caption(page)).toHaveAttribute("data-tutorial", "tutorial.received:place");
  // the pocket beats, with the sticker that came in it
  await expect(page.locator('[data-mark="ring"]')).toBeVisible();
  // no samples for someone who came with a sticker of their own to learn on
  await expect(page.getByRole("button", { name: "X @sticker_notes" })).toHaveCount(0);
  await expect(pocketButton(page)).toHaveAccessibleName("ポケット(1枚)");
  const pocket = await pocketButton(page).boundingBox();
  const paper = await page.locator("[data-facing] [data-paper]").first().boundingBox();
  if (!pocket || !paper) throw new Error("no box");
  await page.mouse.move(pocket.x + pocket.width / 2, pocket.y + 20);
  await page.mouse.down();
  await page.mouse.move(paper.x + paper.width * 0.3, paper.y + paper.height * 0.4, { steps: 12 });
  await page.mouse.up();
  await expect(caption(page)).toHaveAttribute("data-tutorial", "tutorial.received:create");
  await page
    .getByRole("navigation")
    .getByRole("button", { name: "画像からステッカーを作る" })
    .click();
  // one's first, in one tap
  await page.locator('input[type="file"]').setInputFiles("test/fixtures/sample.png");
  const qr = page.getByRole("dialog", { name: "交換用のQR" });
  await expect(qr).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(qr).toHaveCount(0);
  await expect(caption(page)).toHaveAttribute("data-tutorial", "tutorial.received:outro");
  await page.getByRole("button", { name: "閉じる", exact: true }).click();
  await expect(caption(page)).toHaveCount(0);
});

test("brought by a link, the beating create button makes one to give back; it goes on the page", async ({
  page,
}) => {
  await page.goto(`/${fragmentOf("slime")}`);
  await expect(caption(page)).toHaveAttribute("data-tutorial", "tutorial.received:place");
  await page.getByRole("button", { name: "ポケット(1枚)" }).click();
  await page.getByRole("button", { name: "X @sticker_fan2026 を手に取る" }).click();
  await page.getByRole("button", { name: "はがしてページに貼る" }).click();
  await expect(caption(page)).toHaveAttribute("data-tutorial", "tutorial.received:create");
  await page
    .getByRole("navigation")
    .getByRole("button", { name: "画像からステッカーを作る" })
    .click();
  await page.locator('input[type="file"]').setInputFiles("test/fixtures/sample.png");
  const qr = page.getByRole("dialog", { name: "交換用のQR" });
  await expect(qr).toContainText("X @sticker_fan2026 にお返し");
  await page.keyboard.press("Escape");
  await expect(caption(page)).toHaveAttribute("data-tutorial", "tutorial.received:outro");
  // one's own is on the page: the pocket holds nothing of one's own
  await expect(page.getByRole("button", { name: "シール", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "ポケット(0枚)" })).toBeVisible();
});
