/// <reference lib="dom" />
import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import {
  edgeOf,
  fragmentOf,
  placementsPerPage,
  pocketButton,
  receive,
  receiveToPocket,
  savedPositions,
  turnPage,
} from "./helpers.ts";

// The three-dimensional desk (`/`; the tests ask for it with `?room`): its album, drawer and pocket are the real
// ones. Things in the scene are tapped where the scene says they are on the screen.

const SLIME = "X @sticker_fan2026";

type Thing = "album" | "spine" | "drawer" | "drawer-inside" | "pocket" | `desk-sticker:${string}`;
type Handle = {
  readonly where: (t: Thing) => { x: number; y: number } | null;
  readonly drawerOpen: () => boolean;
  readonly deskStickers: () => string[];
  readonly flights: () => number;
};

const where = (page: Page, thing: Thing) =>
  page.evaluate((t) => (window as unknown as { __room?: Handle }).__room?.where(t) ?? null, thing);

async function tap(page: Page, thing: Thing): Promise<void> {
  await expect.poll(() => where(page, thing), { timeout: 15_000 }).not.toBeNull();
  const at = await where(page, thing);
  if (!at) throw new Error(`no ${thing}`);
  await page.mouse.click(at.x, at.y);
}

async function openRoom(page: Page): Promise<void> {
  await page.goto("/?room");
  await expect(page.locator("canvas[data-engine]")).toBeVisible();
  await expect(page.locator("[data-room-ready]")).toHaveCount(1);
  await expect.poll(() => where(page, "pocket"), { timeout: 15_000 }).not.toBeNull();
  // the first frames drawn, the store read
  await page.waitForTimeout(500);
}

type Camera = {
  readonly position: readonly [number, number, number];
  readonly target: readonly [number, number, number];
};
const cameraOf = (page: Page) =>
  page.evaluate(
    () => (window as unknown as { __room?: { camera: () => Camera } }).__room?.camera() ?? null,
  );
const DESK_TOP = 0.75;

test("dragging and zooming only slide along the desk: the camera never sinks", async ({
  page,
  browserName,
}) => {
  test.setTimeout(90_000);
  await openRoom(page);
  const box = await page.locator("canvas[data-engine]").boundingBox();
  if (!box) throw new Error("no canvas");
  const mid = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const before = await cameraOf(page);
  // dragged up a long way, again and again, then down and sideways
  const drag = async (dx: number, dy: number) => {
    await page.mouse.move(mid.x, mid.y);
    await page.mouse.down();
    await page.mouse.move(mid.x + dx, mid.y + dy, { steps: 4 });
    await page.mouse.up();
  };
  await drag(0, -box.height * 0.45);
  await drag(0, -box.height * 0.45);
  await drag(0, -box.height * 0.45);
  const dragged = await cameraOf(page);
  await drag(box.width * 0.4, box.height * 0.4);
  // and come as close as the wheel allows (mobile WebKit has no wheel)
  if (browserName !== "webkit") {
    await page.mouse.move(mid.x, box.y + box.height * 0.9);
    await Array.from({ length: 20 }).reduce<Promise<void>>(
      (p) => p.then(() => page.mouse.wheel(0, -600)),
      Promise.resolve(),
    );
  }
  await page.waitForTimeout(800);
  const close = await cameraOf(page);
  [before, dragged, close].forEach((c) => {
    if (!c) throw new Error("no camera");
    expect(c.target[1]).toBeCloseTo(DESK_TOP, 5);
    expect(c.position[1]).toBeGreaterThan(DESK_TOP + 0.5);
    expect(Math.abs(c.target[0])).toBeLessThanOrEqual(1.5 + 1e-6);
  });
  // the drag moved the view along the desk (its height kept)
  expect(dragged?.target[2]).not.toBeCloseTo(before?.target[2] ?? 0, 2);
  expect(dragged?.position[1]).toBeCloseTo(before?.position[1] ?? 0, 5);
});

// drawn only when something changes or moves (a phone's battery): still, nothing is drawn
test("the desk left still draws nothing; moved, it draws", async ({ page }) => {
  test.setTimeout(60_000);
  await openRoom(page);
  const frames = () =>
    page.evaluate(
      () => (window as unknown as { __room?: { frames: () => number } }).__room?.frames() ?? -1,
    );
  // past the first seconds, drawn every frame to tell a weak device
  await page.waitForTimeout(4000);
  const before = await frames();
  await page.waitForTimeout(2000);
  const still = await frames();
  expect(still - before).toBeLessThanOrEqual(1);
  const box = await page.locator("canvas[data-engine]").boundingBox();
  if (!box) throw new Error("no canvas");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 3, { steps: 6 });
  await page.mouse.up();
  await expect.poll(frames).toBeGreaterThan(still);
});

test("the pocket on the desk opens the pocket", async ({ page }) => {
  await receiveToPocket(page, "slime");
  await openRoom(page);
  await tap(page, "pocket");
  await expect(page.getByRole("dialog", { name: "ポケット" })).toBeVisible();
  await expect(page.getByRole("button", { name: `${SLIME} を手に取る` })).toBeVisible();
});

test("the drawer slides out, and a tap into it opens the drawer", async ({ page }) => {
  await receive(page, "slime", SLIME);
  await page.getByRole("button", { name: SLIME, exact: true }).click();
  await page.getByRole("button", { name: "捨てる" }).click();
  await expect(page.getByRole("button", { name: "引き出し(1枚)" })).toBeVisible();
  await openRoom(page);
  await tap(page, "drawer");
  await expect
    .poll(() =>
      page.evaluate(() => (window as unknown as { __room?: Handle }).__room?.drawerOpen()),
    )
    .toBe(true);
  await tap(page, "drawer-inside");
  await expect(page.getByRole("dialog", { name: "引き出し" })).toBeVisible();
  await page.getByRole("button", { name: `${SLIME} を取り出す` }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  // pushed back in
  await tap(page, "drawer");
  await expect
    .poll(() =>
      page.evaluate(() => (window as unknown as { __room?: Handle }).__room?.drawerOpen()),
    )
    .toBe(false);
});

test("the album, tapped, is come close to and worked on; a tap beside it goes back", async ({
  page,
}) => {
  // a long walk through the room, drawn by software WebGL (the lit, shadowed room takes a while
  // per frame there)
  test.setTimeout(60_000);
  await receive(page, "slime", SLIME);
  await openRoom(page);
  await tap(page, "album");
  await expect(page.locator('[data-room-zoom="close"]')).toHaveCount(1, { timeout: 10_000 });
  const placed = page.getByRole("button", { name: SLIME, exact: true });
  await expect(placed).toBeVisible();
  // the real album: a sticker selected there can be thrown into the drawer
  await placed.click();
  await page.getByRole("button", { name: "捨てる" }).click();
  await expect(placed).toHaveCount(0);
  // beside the book, back to the desk
  await page.mouse.click(8, 8);
  await expect(page.locator('[data-room-zoom="desk"]')).toHaveCount(1, { timeout: 10_000 });
  await expect(page.locator("[data-album]")).toHaveCount(0);
  // the drawer now holds it
  await tap(page, "drawer");
  await expect
    .poll(() =>
      page.evaluate(() => (window as unknown as { __room?: Handle }).__room?.drawerOpen()),
    )
    .toBe(true);
  await tap(page, "drawer-inside");
  await expect(page.getByRole("button", { name: `${SLIME} を取り出す` })).toBeVisible();
});

// the stickers stuck on the bare desk
const onDesk = (page: Page) =>
  page.evaluate(() => (window as unknown as { __room?: Handle }).__room?.deskStickers() ?? []);

// a sticker pulled out of the pocket onto the flat desk, then moved to a place the 3D desk shows
// clear of its things (a left third, in the middle of the depth)
async function stickOnDesk(page: Page): Promise<void> {
  await receiveToPocket(page, "slime");
  // the note of who it came from lies at the foot of a phone's screen for a while
  await expect(page.getByRole("status")).toHaveCount(0, { timeout: 9000 });
  const book = await page.locator("[data-open]").boundingBox();
  const pocket = await pocketButton(page).boundingBox();
  if (!book || !pocket) throw new Error("no book");
  await page.mouse.move(pocket.x + pocket.width / 2, pocket.y + 20);
  await page.mouse.down();
  await page.mouse.move(60, Math.max(40, book.y - 40), { steps: 12 });
  await page.mouse.up();
  await expect.poll(async () => (await savedPositions(page)).length).toBe(1);
  await page.evaluate(async () => {
    const db: IDBDatabase = await new Promise((resolve, reject) => {
      const r = indexedDB.open("sticker-notes");
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    const store = db.transaction("placements", "readwrite").objectStore("placements");
    const rows = await new Promise<{ x: number; y: number }[]>((resolve) => {
      const q = store.getAll();
      q.onsuccess = () => resolve(q.result as { x: number; y: number }[]);
    });
    const done = new Promise((resolve) => {
      store.transaction.oncomplete = resolve;
    });
    rows.forEach((p) => store.put({ ...p, x: 0.15, y: 0.55 }));
    await done;
    db.close();
  });
}

test("a sticker stuck on the flat desk lies on the 3D desk; dragged, it slides and is saved", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await stickOnDesk(page);
  await openRoom(page);
  await expect.poll(() => onDesk(page)).toHaveLength(1);
  const [id] = await onDesk(page);
  const thing = `desk-sticker:${id}` as const;
  const before = await where(page, thing);
  if (!before) throw new Error("not on screen");
  const saved = await savedPositions(page);
  await page.mouse.move(before.x, before.y);
  await page.mouse.down();
  await page.mouse.move(before.x + 140, before.y + 10, { steps: 8 });
  await page.mouse.up();
  await expect
    .poll(async () => (await savedPositions(page))[0]?.x ?? 0)
    .toBeGreaterThan((saved[0]?.x ?? 0) + 0.02);
  const after = await where(page, thing);
  expect((after?.x ?? 0) - before.x).toBeGreaterThan(60);
  // dragged, not tapped: no bar
  await expect(page.getByRole("button", { name: "捨てる" })).toHaveCount(0);
  // still the desk's, not a page's
  expect(await placementsPerPage(page)).toEqual([]);
});

test("a sticker on the 3D desk is selected by a tap, and thrown into the drawer", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await stickOnDesk(page);
  await openRoom(page);
  await expect.poll(() => onDesk(page)).toHaveLength(1);
  const [id] = await onDesk(page);
  await tap(page, `desk-sticker:${id}`);
  await expect(page.getByRole("button", { name: "捨てる" })).toBeVisible();
  await page.getByRole("button", { name: "捨てる" }).click();
  // it hops into the drawer, then is gone from the desk
  await expect.poll(() => onDesk(page), { timeout: 10_000 }).toHaveLength(0);
  // the drawer holds it once the hop is over
  await tap(page, "drawer");
  await expect(async () => {
    await tap(page, "drawer-inside");
    await expect(page.getByRole("dialog", { name: "引き出し" })).toBeVisible({ timeout: 1500 });
  }).toPass({ timeout: 15_000 });
  await expect(page.getByRole("button", { name: `${SLIME} を取り出す` })).toBeVisible();
});

test("a sticker arriving in the pocket flies in", async ({ page }) => {
  test.setTimeout(60_000);
  await openRoom(page);
  await page.evaluate((hash) => {
    location.hash = hash;
  }, fragmentOf("slime"));
  await page.waitForFunction(
    () => ((window as unknown as { __room?: Handle }).__room?.flights() ?? 0) > 0,
    null,
    { polling: "raf", timeout: 10_000 },
  );
  await expect
    .poll(() =>
      page.evaluate(() => (window as unknown as { __room?: Handle }).__room?.flights() ?? -1),
    )
    .toBe(0);
  await tap(page, "pocket");
  await expect(page.getByRole("button", { name: `${SLIME} を手に取る` })).toBeVisible();
});

const createButton = (page: Page) =>
  page.getByRole("navigation").getByRole("button", { name: "画像からステッカーを作る" });

test("the toolbar lies on the desk: a sticker made goes onto the album's open spread", async ({
  page,
}) => {
  await openRoom(page);
  await createButton(page).click();
  await page.locator('input[type="file"]').setInputFiles({
    name: "sample.png",
    mimeType: "image/png",
    buffer: readFileSync("test/fixtures/sample.png"),
  });
  await expect(page.getByRole("img", { name: "作成中のステッカー" })).toBeVisible();
  await page.getByRole("button", { name: "シール帳に貼る" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect.poll(() => placementsPerPage(page)).toEqual([1]);
  // on the album: come close, it is there
  await tap(page, "album");
  await expect(page.locator('[data-room-zoom="close"]')).toHaveCount(1, { timeout: 10_000 });
  await expect(page.getByRole("button", { name: "シール", exact: true })).toBeVisible();
});

test("the toolbar on the desk opens the print dialog and the menu", async ({ page }) => {
  await receiveToPocket(page, "slime");
  await openRoom(page);
  await page.getByRole("button", { name: "印刷", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "印刷" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "メニュー", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "メニュー" })).toBeVisible();
});

test("a sticker received by link on the desk: the note, the beat, and it is in the pocket", async ({
  page,
}) => {
  await openRoom(page);
  await page.evaluate((hash) => {
    location.hash = hash;
  }, fragmentOf("slime"));
  await expect(page.getByRole("status").filter({ hasText: "から" })).toHaveText(
    "@sticker_fan2026 から",
  );
  await expect(createButton(page)).toHaveAttribute("data-beat", "true");
  await tap(page, "pocket");
  await expect(page.getByRole("dialog", { name: "ポケット" })).toBeVisible();
  await expect(page.getByRole("button", { name: `${SLIME} を手に取る` })).toBeVisible();
});

test.describe("the first visit on the desk", () => {
  // as a new visitor meets it (the other tests skip it)
  test.use({
    storageState: {
      cookies: [],
      origins: [
        {
          origin: `http://localhost:${process.env.E2E_PORT ?? 4173}`,
          localStorage: [{ name: "sticker-notes:light-room", value: "1" }],
        },
      ],
    },
  });

  const caption = (page: Page) => page.locator("[data-tutorial]");
  const cue = (page: Page) => page.locator('[data-tutorial] [data-mark="ring"]');

  // the cue's ring lies over a thing of the scene
  async function ringOver(page: Page, thing: Thing): Promise<void> {
    await expect(cue(page)).toBeVisible();
    await expect
      .poll(async () => {
        const at = await where(page, thing);
        const box = await cue(page).locator("span").first().boundingBox();
        if (!at || !box) return Infinity;
        return Math.hypot(box.x + box.width / 2 - at.x, box.y + box.height / 2 - at.y);
      })
      .toBeLessThan(8);
  }

  test("the album beats from afar; close over it, the samples are peeled and the page turned; made, one's own is shown as a QR", async ({
    page,
  }) => {
    // the whole first visit, with a 3D scene drawn all along
    test.setTimeout(90_000);
    await page.goto("/?room");
    await expect(caption(page)).toHaveAttribute("data-tutorial", "tutorial.start:peel");
    // seen from afar: the album is what to come close to
    await ringOver(page, "album");
    await tap(page, "album");
    await expect(page.locator('[data-room-zoom="close"]')).toHaveCount(1, { timeout: 10_000 });
    // close over it: a sample's edge curls up, as on the 2D desk
    await expect(page.locator("[data-teased]")).toHaveCount(1);
    const sample = page
      .locator("[data-facing]")
      .getByRole("button", { name: "X @sticker_notes" })
      .first();
    const from = await edgeOf(sample);
    const book = await page.locator("[data-open] [data-facing]").first().boundingBox();
    if (!book) throw new Error("no page");
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x - 20, from.y - 30, { steps: 6 });
    await expect(caption(page)).toHaveAttribute("data-tutorial", "tutorial.start:place");
    // put down elsewhere on the page
    await page.mouse.move(book.x + book.width * 0.5, book.y + book.height * 0.8, { steps: 8 });
    await page.mouse.up();
    await expect(caption(page)).toHaveAttribute("data-tutorial", "tutorial.start:turn");
    await turnPage(page, 1);
    await expect(caption(page)).toHaveAttribute("data-tutorial", "tutorial.start:create");
    // the create button on the toolbar beats
    await expect(cue(page)).toBeVisible();
    await createButton(page).click();
    await expect(caption(page)).toHaveAttribute("data-tutorial", "tutorial.start:making");
    await page.locator('input[type="file"]').setInputFiles("test/fixtures/sample.png");
    await expect(caption(page)).toHaveAttribute("data-tutorial", "tutorial.start:give");
    // nothing made up arrives in the pocket
    await expect(pocketButton(page)).toHaveAccessibleName("ポケット(0枚)");
    // from afar, the album beats again: one's own is on its page
    await page.mouse.click(8, 8);
    await expect(page.locator('[data-room-zoom="desk"]')).toHaveCount(1, { timeout: 10_000 });
    await ringOver(page, "album");
    await tap(page, "album");
    await expect(page.locator('[data-room-zoom="close"]')).toHaveCount(1, { timeout: 10_000 });
    // close over it, one's own beats; chosen, its QR button; shown, the last card
    await expect(cue(page)).toBeVisible();
    await page.getByRole("button", { name: "シール", exact: true }).click();
    await page.getByRole("toolbar").getByRole("button", { name: "交換用のQR" }).click();
    await expect(page.getByRole("dialog", { name: "交換用のQR" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(caption(page)).toHaveAttribute("data-tutorial", "tutorial.start:outro");
  });
});

test.describe("which desk", () => {
  // as a visitor comes (the other tests ask for the flat desk); the tutorial left out
  test.use({
    storageState: {
      cookies: [],
      origins: [
        {
          origin: `http://localhost:${process.env.E2E_PORT ?? 4173}`,
          localStorage: [
            { name: "sticker-notes:skip-tutorial", value: "1" },
            { name: "sticker-notes:light-room", value: "1" },
          ],
        },
      ],
    },
  });

  test("the album lies on the 3D desk", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("canvas[data-engine]")).toBeVisible();
    await expect(page.locator("[data-room-zoom]")).toHaveCount(1);
    await expect(createButton(page)).toBeVisible();
  });

  test("a browser that cannot draw in 3D has the flat desk", async ({ page }) => {
    await page.addInitScript(() => {
      const plain = HTMLCanvasElement.prototype.getContext;
      Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
        value: function (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) {
          return kind.startsWith("webgl") ? null : Reflect.apply(plain, this, [kind, ...rest]);
        },
      });
    });
    await page.goto("/");
    await expect(page.locator("[data-desk-view]")).toHaveCount(1);
    await expect(page.locator("[data-room-zoom]")).toHaveCount(0);
    await expect(createButton(page)).toBeVisible();
  });

  test("`?flat` asks for the flat desk", async ({ page }) => {
    await page.goto("/?flat");
    await expect(page.locator("[data-desk-view]")).toHaveCount(1);
    await expect(page.locator("[data-room-zoom]")).toHaveCount(0);
  });
});
