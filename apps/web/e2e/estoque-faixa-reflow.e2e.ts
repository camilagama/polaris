/// <reference lib="dom" />
import type { Page } from "@playwright/test";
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
 * The "Precisa de ação" strip of Estoque when every count is a full page ("100 ou mais"): at 320 px with the browser
 * font at 20 px no link leaves the card or the window, and at 360 px (and around it) the count never ends a line
 * alone, because a long link breaks anywhere except between the count and the word after it (a short one does not
 * break at all).
 */
skipOutsideChromium();

const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};
const NOW = new Date("2026-10-30T15:00:00.000Z");
const PAGE_SIZE = 100;
const LOW_STOCK_LIMIT = 5;
const DEFAULT_FONT_PIXELS = 16;
const WIDTHS_AROUND_360 = [
  340, 344, 348, 352, 356, 360, 364, 368, 372, 376, 380,
];
const ALL_THREE = {
  full: ['"stock":"without_stock"', '"stock":"low"', '"cost":"unknown"'],
  texts: [
    "100 ou mais itens sem saldo",
    "100 ou mais com saldo baixo",
    "100 ou mais sem custo",
  ],
  title: "nos três avisos",
};
const LOW_FIRST = {
  full: ['"stock":"low"', '"cost":"unknown"'],
  texts: ["100 ou mais itens com saldo baixo", "100 ou mais sem custo"],
  title: "em com saldo baixo e sem custo (o primeiro leva 'itens')",
};
const STORES = [ALL_THREE, LOW_FIRST];
type Store = (typeof STORES)[number];
const STRIP = '[data-slot="action-strip"]';
const COUNT_AND_WORD = String.raw`^[\d.,]+(?:\sou\smais)?\s\S+`;

const rpc = (json: unknown) => ({
  body: JSON.stringify({ json, meta: [] }),
  contentType: "application/json",
  headers: { ...WORKER_MARK },
});

const entry = (n: number) => ({
  isDefaultVariant: true,
  listPrice: "50.00",
  movingAverageCost: null,
  productId: `0199c2d0-0000-7000-8000-${String(n).padStart(12, "0")}`,
  productName: `Produto ${n}`,
  productStatus: "active",
  quantity: 0,
  sku: null,
  updatedAt: NOW.toISOString(),
  values: [],
  variantId: `0199c2d0-0000-7000-9000-${String(n).padStart(12, "0")}`,
  version: 1,
});

const FULL_PAGE = Array.from({ length: PAGE_SIZE }, (_, n) => entry(n + 1));

async function openStock(
  page: Page,
  width: number,
  fontPixels: number,
  store: Store
) {
  await openReflowViewport(page, { fontPixels, width });
  await page.clock.setFixedTime(NOW);
  await page.route("**/api/auth/get-session", (route) =>
    route.fulfill({
      body: JSON.stringify({ session: { id: "s" }, user: { id: "u" } }),
      contentType: "application/json",
      headers: { ...WORKER_MARK },
    })
  );
  await serveHealth(page);
  await page.route("**/rpc/**", (route) => {
    const procedure = new URL(route.request().url()).pathname.replace(
      "/rpc/",
      ""
    );
    if (procedure === "organization/listMine") {
      return route.fulfill(
        rpc({ billingSelfService: true, organizations: [ORGANIZATION] })
      );
    }
    if (procedure === "stockSettings/get") {
      return route.fulfill(rpc({ lowStockThreshold: LOW_STOCK_LIMIT }));
    }
    if (procedure === "inventory/listBalances") {
      const body = route.request().postData() ?? "";
      return route.fulfill(
        store.full.some((marker) => body.includes(marker))
          ? rpc({ entries: FULL_PAGE, nextCursor: "mais" })
          : rpc({ entries: [], nextCursor: null })
      );
    }
    return route.abort("internetdisconnected");
  });
  await page.goto("/inventory");
  const links = page.locator(`${STRIP} a`);
  await expect(links).toHaveText(store.texts, { timeout: 20_000 });
  await expectReflowFont(page, fontPixels);
  return links;
}

interface LineEnd {
  name: string;
  right: number;
}

/** Where each line of each link of the strip ends, the card's inner right edge (padding and border out) and the window's width. */
function readLines(page: Page) {
  return page.evaluate((selector) => {
    const card = document.querySelector(selector);
    const lines: { name: string; right: number }[] = [];
    for (const anchor of card?.querySelectorAll("a") ?? []) {
      for (const rect of anchor.getClientRects()) {
        lines.push({ name: anchor.textContent ?? "", right: rect.right });
      }
    }
    const style = card ? getComputedStyle(card) : null;
    const inset =
      Number.parseFloat(style?.paddingRight ?? "0") +
      Number.parseFloat(style?.borderRightWidth ?? "0");
    return {
      cardRight: (card?.getBoundingClientRect().right ?? 0) - inset,
      lines,
      windowWidth: window.innerWidth,
    };
  }, STRIP) as Promise<{
    cardRight: number;
    lines: LineEnd[];
    windowWidth: number;
  }>;
}

/** The tops of the lines the count and the word after it sit on, for each link: one top when they stay together. */
function readCountTops(page: Page) {
  return page.evaluate(
    ([selector, pattern]) => {
      const countAndWord = new RegExp(pattern);
      const tops: { name: string; tops: number[] }[] = [];
      for (const anchor of document.querySelectorAll(`${selector} a`)) {
        const name = anchor.textContent ?? "";
        const length = countAndWord.exec(name)?.[0].length ?? 0;
        const range = document.createRange();
        const walker = document.createTreeWalker(anchor, NodeFilter.SHOW_TEXT);
        let seen = 0;
        range.setStart(anchor, 0);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const size = node.textContent?.length ?? 0;
          if (seen + size >= length) {
            range.setEnd(node, length - seen);
            break;
          }
          seen += size;
        }
        tops.push({
          name,
          tops: [...range.getClientRects()].map((rect) => Math.round(rect.top)),
        });
      }
      return tops;
    },
    [STRIP, COUNT_AND_WORD] as const
  );
}

for (const store of STORES) {
  reflowTest(
    `a 320 px com letra de 20 px e '100 ou mais' ${store.title}, nenhum link da faixa passa do cartão nem da janela`,
    async ({ page }) => {
      await openStock(page, 320, 20, store);
      const { cardRight, lines, windowWidth } = await readLines(page);
      expect(lines.length).toBeGreaterThanOrEqual(store.texts.length);
      for (const line of lines) {
        expect(line.right, `${line.name} dentro do cartão`).toBeLessThanOrEqual(
          cardRight + 0.5
        );
        expect(line.right, `${line.name} dentro da janela`).toBeLessThanOrEqual(
          windowWidth
        );
      }
      await assertNoPageScroll(page);
    }
  );

  reflowTest(
    `a 360 px com letra normal e '100 ou mais' ${store.title}, a contagem nunca fica sozinha no fim de uma linha`,
    async ({ page }) => {
      await openStock(page, 360, DEFAULT_FONT_PIXELS, store);
      for (const width of WIDTHS_AROUND_360) {
        // biome-ignore lint/performance/noAwaitInLoops: one width after the other, on the same page
        await page.setViewportSize({ height: 740, width });
        const split = await readCountTops(page);
        expect(split).toHaveLength(store.texts.length);
        for (const link of split) {
          expect(
            new Set(link.tops).size,
            `${link.name} a ${width} px: a contagem e a palavra seguinte na mesma linha`
          ).toBe(1);
        }
      }
    }
  );
}
