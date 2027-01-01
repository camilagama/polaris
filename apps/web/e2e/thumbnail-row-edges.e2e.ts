/// <reference lib="dom" />
import type { Page, Route } from "@playwright/test";
import { expect } from "@playwright/test";
import {
  expectReflowFont,
  openReflowViewport,
  reflowTest,
  skipOutsideChromium,
} from "./reflow";
import { serveHealth, WORKER_MARK } from "./worker-mark";

/**
 * Where the text starts in the rows that a thumbnail leads. The thumbnail is 40 px whatever the browser font and the gap
 * beside it grows with it, so the note under a Produtos row and the ghost of the Estoque list have to follow both to
 * start at the x of the name.
 */
skipOutsideChromium();

const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};
const NOW = new Date("2026-10-14T12:00:00-03:00");
const STAMP = NOW.toISOString();
const id = (n: number) => `0199c2d0-0000-7000-8000-0000000000${n}`;
const NAME = "Camiseta de algodão";
const ONE_PIXEL = 1;
const THUMB_PIXELS = 40;
const ROW_MENU_NAME = /^Mais ações para /;

const PRODUCT = {
  archivedAt: null,
  categoryId: null,
  coverAssetId: null,
  createdAt: STAMP,
  deletedAt: null,
  description: null,
  id: id(21),
  name: NAME,
  organizationId: ORGANIZATION.id,
  status: "active",
  updatedAt: STAMP,
  version: 1,
};

const ENTRY = {
  coverAssetId: null,
  isDefaultVariant: false,
  listPrice: "50.00",
  movingAverageCost: "12.000000",
  productId: id(21),
  productName: NAME,
  productStatus: "active",
  quantity: 5,
  sku: "SKU-1",
  updatedAt: STAMP,
  values: [{ optionName: "color", optionValueName: "Azul" }],
  variantId: id(41),
  version: 1,
};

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

/** The signed-in screens with the API answered here. An archive is never answered, so its row keeps the note. */
async function openScreen(
  page: Page,
  {
    font,
    holdList = false,
    path,
    thumbs,
    width,
  }: {
    font: number;
    holdList?: boolean;
    path: "/inventory" | "/products";
    thumbs: boolean;
    width: number;
  }
): Promise<Held> {
  const waiting: Route[] = [];
  const entries = { entries: [ENTRY], nextCursor: null };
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
    "category/list": { categories: [] },
    "inventory/listBalances": entries,
    "organization/listMine": {
      mediaThumbs: thumbs,
      organizations: [ORGANIZATION],
    },
    "product/list": { products: [PRODUCT] },
  };
  await page.route("**/rpc/**", (route) => {
    const procedure = new URL(route.request().url()).pathname.replace(
      "/rpc/",
      ""
    );
    if (procedure.endsWith("/archive")) {
      return;
    }
    // the list reads a page of 50; the counts of the strip above it ask for less and are answered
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
  await page.goto(path);
  await expectReflowFont(page, font);
  return held;
}

const leftOf = (element: Element) => element.getBoundingClientRect().left;

const NOTE_CASES = [
  { font: 20, width: 320 },
  { font: 20, width: 360 },
  { font: 16, width: 1280 },
];

for (const { font, width } of NOTE_CASES) {
  for (const thumbs of [true, false]) {
    reflowTest(
      `a ${width} px com letra de ${font} px a nota de Produtos ${thumbs ? "com" : "sem"} miniaturas começa no x do nome`,
      async ({ page }) => {
        await openScreen(page, { font, path: "/products", thumbs, width });
        const row = page.locator("li[data-product-id]");
        await expect(row.locator("[data-thumbnail]")).toHaveCount(
          thumbs ? 1 : 0
        );
        await row.getByRole("button", { name: ROW_MENU_NAME }).click();
        await page.getByRole("menuitem", { name: "Arquivar" }).click();
        const note = row.getByText("Arquivando…");
        await expect(note).toBeVisible();
        const nameX = await row
          .locator("span > span.sr-only")
          .locator("..")
          .evaluate(leftOf);
        expect(
          Math.abs((await note.evaluate(leftOf)) - nameX)
        ).toBeLessThanOrEqual(ONE_PIXEL);
      },
      { coarse: width < 1280 }
    );
  }
}

const SKELETON = '[data-list-block] [data-slot="stock-row-skeleton"]';
/** The ghost that stands for the rest of the list, under the row kept for the open panel. */
const KEPT_SKELETON = '[data-list-block] li [data-slot="stock-row-skeleton"]';

/** The first ghost row: where its text starts, how tall it is and the square it leads with, if any. */
function readGhost(page: Page, selector = SKELETON) {
  return page
    .locator(selector)
    .first()
    .evaluate((row) => {
      // grid of the row > name and photo > the name block, last, after the square if any
      const text = row.firstElementChild?.firstElementChild?.lastElementChild;
      const mark = text?.previousElementSibling?.getBoundingClientRect();
      return {
        height: row.getBoundingClientRect().height,
        mark: mark ? { h: mark.height, w: mark.width } : null,
        textX: text?.getBoundingClientRect().left ?? Number.NaN,
      };
    });
}

const stockRow = (page: Page) => page.locator("li[data-stock-row]");

/** What the ready row holds, without its padding and rule. */
const stockRowHeight = (page: Page) =>
  stockRow(page).evaluate((row) => {
    const style = getComputedStyle(row);
    return (
      row.getBoundingClientRect().height -
      Number.parseFloat(style.paddingTop) -
      Number.parseFloat(style.paddingBottom) -
      Number.parseFloat(style.borderTopWidth) -
      Number.parseFloat(style.borderBottomWidth)
    );
  });

const stockNameX = (page: Page) =>
  stockRow(page)
    .locator("p", { hasText: NAME })
    .evaluate((element) => element.parentElement?.getBoundingClientRect().left);

function expectGhost(
  ghost: Awaited<ReturnType<typeof readGhost>>,
  {
    nameX,
    rowHeight,
    thumbs,
  }: { nameX: number; rowHeight: number; thumbs: boolean }
) {
  expect(Math.abs(ghost.textX - nameX)).toBeLessThanOrEqual(ONE_PIXEL);
  expect(ghost.mark).toEqual(
    thumbs ? { h: THUMB_PIXELS, w: THUMB_PIXELS } : null
  );
  expect(Math.abs(ghost.height - rowHeight)).toBeLessThanOrEqual(ONE_PIXEL);
}

const GHOST_CASES = [
  { font: 16, width: 360 },
  { font: 20, width: 360 },
  { font: 16, width: 1280 },
];

for (const { font, width } of GHOST_CASES) {
  for (const thumbs of [true, false]) {
    reflowTest(
      `a ${width} px com letra de ${font} px o texto do esqueleto do Estoque ${thumbs ? "com" : "sem"} miniaturas não anda quando a lista chega`,
      async ({ page }) => {
        const { release } = await openScreen(page, {
          font,
          holdList: true,
          path: "/inventory",
          thumbs,
          width,
        });
        await expect(page.locator(SKELETON).first()).toBeVisible();
        const ghost = await readGhost(page);
        await release();
        await expect(stockRow(page)).toHaveCount(1);
        const nameX = (await stockNameX(page)) ?? Number.NaN;
        const rowHeight = await stockRowHeight(page);
        expectGhost(ghost, { nameX, rowHeight, thumbs });
      },
      { coarse: width < 1280 }
    );

    reflowTest(
      `a ${width} px com letra de ${font} px o esqueleto sob a linha mantida do Estoque ${thumbs ? "com" : "sem"} miniaturas começa no x do nome dela`,
      async ({ page }) => {
        const held = await openScreen(page, {
          font,
          path: "/inventory",
          thumbs,
          width,
        });
        await expect(stockRow(page)).toHaveCount(1);
        const rowHeight = await stockRowHeight(page);
        await page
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
        await expect(page.locator(KEPT_SKELETON)).toBeVisible();
        await expect(page.locator("li[data-stock-kept]")).toHaveCount(1);
        const ghost = await readGhost(page, KEPT_SKELETON);
        const nameX = (await stockNameX(page)) ?? Number.NaN;
        expectGhost(ghost, { nameX, rowHeight, thumbs });
      },
      { coarse: width < 1280 }
    );
  }
}
