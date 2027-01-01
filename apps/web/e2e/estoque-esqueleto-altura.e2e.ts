/// <reference lib="dom" />
import type { Page, Route } from "@playwright/test";
import { expect } from "@playwright/test";
import {
  assertNoPageScroll,
  expectReflowFont,
  openReflowViewport,
  reflowTest,
  skipOutsideChromium,
} from "./reflow";
import { serveHealth, WORKER_MARK } from "./worker-mark";

/**
 * The ghost row of the Estoque list is as tall as the row that replaces it (one name line, one support line, balance
 * and cost known), so the list does not grow when the data arrives.
 */
skipOutsideChromium();

const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};
const NOW = new Date("2026-10-14T12:00:00-03:00");
const NAME = "Meia";
const id = (n: number) => `0199c2d0-0000-7000-8000-0000000000${n}`;
const ONE_PIXEL = 1;

const ENTRIES = [1, 2, 3].map((n) => ({
  coverAssetId: null,
  isDefaultVariant: false,
  listPrice: "50.00",
  movingAverageCost: "62.400000",
  productId: id(20 + n),
  productName: NAME,
  productStatus: "active",
  quantity: 5,
  sku: "A1",
  updatedAt: NOW.toISOString(),
  values: [{ optionName: "cor", optionValueName: "Azul" }],
  variantId: id(40 + n),
  version: 1,
}));

const rpc = (json: unknown) => ({
  body: JSON.stringify({ json, meta: [] }),
  contentType: "application/json",
  headers: { ...WORKER_MARK },
  status: 200,
});

/** A refusal the screen does not read again by itself. */
const REFUSED = {
  ...rpc({ code: "BAD_REQUEST", message: "refused", status: 400 }),
  status: 400,
};

interface Held {
  /** While true, the reads of the list wait for `release`. */
  holding: boolean;
  /** While true, the reads of the list are refused. */
  refusing: boolean;
  release: () => Promise<void>;
}

/** The Estoque signed in, with the API answered here. */
async function openStock(
  page: Page,
  {
    font,
    holdList,
    thumbs,
    width,
  }: { font: number; holdList: boolean; thumbs: boolean; width: number }
): Promise<Held> {
  const waiting: Route[] = [];
  const entries = { entries: ENTRIES, nextCursor: null };
  const held: Held = {
    holding: holdList,
    refusing: false,
    release: async () => {
      await expect.poll(() => waiting.length).toBeGreaterThan(0);
      held.holding = false;
      await Promise.all(
        waiting.splice(0).map((route) => route.fulfill(rpc(entries)))
      );
    },
  };
  await openReflowViewport(page, { fontPixels: font, width });
  await serveHealth(page);
  await page.route("**/api/auth/get-session", (route) =>
    route.fulfill({
      body: JSON.stringify({ session: { id: "s" }, user: { id: "u" } }),
      contentType: "application/json",
      headers: { ...WORKER_MARK },
    })
  );
  const answers: Record<string, unknown> = {
    "inventory/listBalances": entries,
    "organization/listMine": {
      mediaThumbs: thumbs,
      organizations: [ORGANIZATION],
    },
  };
  await page.route("**/rpc/**", (route) => {
    const procedure = new URL(route.request().url()).pathname.replace(
      "/rpc/",
      ""
    );
    // the list reads a page of 50; the counts of the strip above it ask for more and are answered
    const listRead =
      procedure === "inventory/listBalances" &&
      route.request().postData()?.includes('"limit":50');
    if (listRead && held.refusing) {
      return route.fulfill(REFUSED);
    }
    if (listRead && held.holding) {
      waiting.push(route);
      return;
    }
    return procedure in answers
      ? route.fulfill(rpc(answers[procedure]))
      : route.abort("internetdisconnected");
  });
  await page.clock.setFixedTime(NOW);
  await page.goto("/inventory");
  await expectReflowFont(page, font);
  return held;
}

const GHOST = '[data-list-block] [data-slot$="row-skeleton"]';
const ROW = "li[data-stock-row]";

const heightOf = (element: Element) => element.getBoundingClientRect().height;

/** What a box holds, without its padding and its rule, which depend on its place in the list. */
const contentHeightOf = (element: Element) => {
  const style = getComputedStyle(element);
  return (
    element.getBoundingClientRect().height -
    Number.parseFloat(style.paddingTop) -
    Number.parseFloat(style.paddingBottom) -
    Number.parseFloat(style.borderTopWidth) -
    Number.parseFloat(style.borderBottomWidth)
  );
};

/** The bars with no width or ending outside the card that holds the list by more than 1 px. */
const barsOutsideCard = (page: Page) =>
  page.locator("[data-list-block]").evaluate((card) => {
    const edges = card.getBoundingClientRect();
    return Array.from(card.querySelectorAll('[data-slot="skeleton"]')).filter(
      (bar) => {
        const box = bar.getBoundingClientRect();
        return (
          box.width === 0 ||
          box.left < edges.left - 1 ||
          box.right > edges.right + 1
        );
      }
    ).length;
  });

const CASES = [320, 360, 760, 1280].flatMap((width) =>
  [16, 20].flatMap((font) =>
    [true, false].map((thumbs) => ({ font, thumbs, width }))
  )
);

for (const { font, thumbs, width } of CASES) {
  const photo = thumbs ? "com" : "sem";

  reflowTest(
    `a ${width} px com letra de ${font} px a linha-esqueleto do Estoque ${photo} foto tem a altura da linha pronta`,
    async ({ page }) => {
      const { release } = await openStock(page, {
        font,
        holdList: true,
        thumbs,
        width,
      });
      // the slot of the list that holds the ghost, so the padding and the rule count as in the row
      const slot = page.locator(GHOST).first().locator("..");
      await expect(slot).toBeVisible();
      await assertNoPageScroll(page);
      await expect(
        slot.locator('[data-slot="skeleton"]').first()
      ).toBeVisible();
      expect(await barsOutsideCard(page)).toBe(0);
      const ghost = await slot.evaluate(heightOf);
      await release();
      await expect(page.locator(ROW)).toHaveCount(ENTRIES.length);
      await expect(page.locator(`${ROW} [data-thumbnail]`)).toHaveCount(
        thumbs ? ENTRIES.length : 0
      );
      const row = await page.locator(ROW).first().evaluate(heightOf);
      expect(Math.abs(ghost - row)).toBeLessThanOrEqual(ONE_PIXEL);
    },
    { coarse: width < 1280 }
  );

  reflowTest(
    `a ${width} px com letra de ${font} px o esqueleto sob a linha mantida do Estoque ${photo} foto tem a altura da linha pronta`,
    async ({ page }) => {
      const held = await openStock(page, {
        font,
        holdList: false,
        thumbs,
        width,
      });
      const first = page.locator(ROW).first();
      await expect(page.locator(ROW)).toHaveCount(ENTRIES.length);
      await expect(first.locator("[data-thumbnail]")).toHaveCount(
        thumbs ? 1 : 0
      );
      const row = await first.evaluate(contentHeightOf);
      await first
        .getByRole("button", { name: `Contar estoque de ${NAME}, Azul` })
        .click();
      // something typed holds the row on the page; the list only goes back to loading after a read that failed
      await page.getByLabel("Quantidade contada").fill("7");
      held.refusing = true;
      await page.getByLabel("Buscar no estoque").fill("outra coisa");
      const retry = page.getByRole("button", { name: "Tentar novamente" });
      await expect(retry).toBeVisible();
      held.refusing = false;
      held.holding = true;
      await retry.click();
      const ghost = page.locator(GHOST);
      await expect(ghost).toBeVisible();
      await assertNoPageScroll(page);
      await expect(
        ghost.locator('[data-slot="skeleton"]').first()
      ).toBeVisible();
      expect(await barsOutsideCard(page)).toBe(0);
      expect(
        Math.abs((await ghost.evaluate(heightOf)) - row)
      ).toBeLessThanOrEqual(ONE_PIXEL);
    },
    { coarse: width < 1280 }
  );
}
