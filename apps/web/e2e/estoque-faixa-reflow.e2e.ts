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
 * break at all). No line of the strip opens or closes with a "·" that is seen, and a strip that fits in one line draws
 * every piece where plain inline text would.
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
const FEW = {
  counts: {
    '"cost":"unknown"': 1,
    '"stock":"low"': 3,
    '"stock":"without_stock"': 1,
  },
  full: [],
  texts: ["1 item sem saldo", "3 com saldo baixo", "1 sem custo"],
  title: "1, 3 e 1",
};
const TWO_LINKS = {
  counts: { '"cost":"unknown"': 1, '"stock":"without_stock"': 1 },
  full: [],
  texts: ["1 item sem saldo", "1 sem custo"],
  title: "dois links",
};
interface Store {
  counts?: Record<string, number>;
  full: string[];
  texts: string[];
  title: string;
}
const UNBROKEN_LINK_LENGTH = 21;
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
      if (store.full.some((marker) => body.includes(marker))) {
        return route.fulfill(rpc({ entries: FULL_PAGE, nextCursor: "mais" }));
      }
      const [, count = 0] =
        Object.entries(store.counts ?? {}).find(([marker]) =>
          body.includes(marker)
        ) ?? [];
      return route.fulfill(
        rpc({ entries: FULL_PAGE.slice(0, count), nextCursor: null })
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

interface Box {
  height: number;
  left: number;
  top: number;
  width: number;
}
interface Piece extends Box {
  dot: boolean;
}

/** The box of every "·" written in the strip, in the order of the text. */
function readDotBoxes(page: Page): Promise<Box[]> {
  return page.evaluate((selector) => {
    const boxes: {
      height: number;
      left: number;
      top: number;
      width: number;
    }[] = [];
    const card = document.querySelector(selector);
    if (!card) {
      return boxes;
    }
    const walker = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const at = node.textContent?.indexOf("·") ?? -1;
      if (at >= 0) {
        const range = document.createRange();
        range.setStart(node, at);
        range.setEnd(node, at + 1);
        const { height, left, top, width } = range.getBoundingClientRect();
        boxes.push({ height, left, top, width });
      }
    }
    return boxes;
  }, STRIP);
}

/** Paints the glyph of one "·" transparent, or gives it its ink back, without touching the layout. */
function paintDot(page: Page, position: number, inked: boolean) {
  return page.evaluate(
    ([selector, at, visible]) => {
      const name = "strip-dot";
      if (visible) {
        CSS.highlights.delete(name);
        return;
      }
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(`::highlight(${name}) { color: transparent; }`);
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
      const card = document.querySelector(selector);
      if (!card) {
        return;
      }
      const walker = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
      let seen = 0;
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const index = node.textContent?.indexOf("·") ?? -1;
        if (index < 0) {
          continue;
        }
        if (seen === at) {
          const range = new Range();
          range.setStart(node, index);
          range.setEnd(node, index + 1);
          CSS.highlights.set(name, new Highlight(range));
          return;
        }
        seen += 1;
      }
    },
    [STRIP, position, inked] as const
  );
}

/** A "·" is seen when taking its ink away changes what is on the screen where it is. */
async function isDotSeen(page: Page, position: number, box: Box) {
  const clip = {
    height: box.height,
    width: Math.ceil(box.width) + 1,
    x: Math.floor(box.left),
    y: box.top,
  };
  const inked = await page.screenshot({ clip });
  await paintDot(page, position, false);
  const blank = await page.screenshot({ clip });
  await paintDot(page, position, true);
  return !inked.equals(blank);
}

/** The lines drawn by the strip, each with its pieces from left to right: the fragments of the links and the seen "·". */
async function readDrawnLines(page: Page) {
  const dots = await readDotBoxes(page);
  const pieces: Piece[] = await page.evaluate((selector) => {
    const links = document.querySelectorAll(`${selector} a`);
    return [...links].flatMap((anchor) => {
      const range = document.createRange();
      range.selectNodeContents(anchor);
      return [...range.getClientRects()].map(
        ({ height, left, top, width }) => ({
          dot: false,
          height,
          left,
          top,
          width,
        })
      );
    });
  }, STRIP);
  for (const [position, box] of dots.entries()) {
    // biome-ignore lint/performance/noAwaitInLoops: one glyph at a time on the same page
    if (await isDotSeen(page, position, box)) {
      pieces.push({ ...box, dot: true });
    }
  }
  const lines: Piece[][] = [];
  for (const piece of pieces.sort((a, b) => a.top - b.top)) {
    const middle = piece.top + piece.height / 2;
    const line = lines.find(([first]) => {
      const top = first?.top ?? 0;
      return middle > top && middle < top + (first?.height ?? 0);
    });
    if (line) {
      line.push(piece);
    } else {
      lines.push([piece]);
    }
  }
  return {
    dots: dots.length,
    lines: lines.map((line) => line.sort((a, b) => a.left - b.left)),
  };
}

async function expectNoDotAtTheEndsOfALine(
  page: Page,
  links: number,
  where: string
) {
  const { dots, lines } = await readDrawnLines(page);
  expect(dots, `${where}: um "·" entre cada dois links`).toBe(links - 1);
  for (const [number, line] of lines.entries()) {
    expect(
      line[0]?.dot,
      `${where}: a linha ${number + 1} não começa em "·"`
    ).toBe(false);
    expect(
      line.at(-1)?.dot,
      `${where}: a linha ${number + 1} não termina em "·"`
    ).toBe(false);
  }
}

const NARROW_CASES = [
  { fontPixels: DEFAULT_FONT_PIXELS, width: 320 },
  { fontPixels: DEFAULT_FONT_PIXELS, width: 360 },
  { fontPixels: 20, width: 320 },
  { fontPixels: 20, width: 360 },
];

for (const store of [FEW, ALL_THREE, LOW_FIRST]) {
  for (const { fontPixels, width } of NARROW_CASES) {
    reflowTest(
      `a ${width} px com letra de ${fontPixels} px e ${store.title}, nenhuma linha da faixa começa nem termina em '·' e nada sai do cartão`,
      async ({ page }) => {
        await openStock(page, width, fontPixels, store);
        await expectNoDotAtTheEndsOfALine(
          page,
          store.texts.length,
          `${width} px`
        );
        const { cardRight, lines, windowWidth } = await readLines(page);
        for (const line of lines) {
          expect(
            line.right,
            `${line.name} dentro do cartão`
          ).toBeLessThanOrEqual(cardRight + 0.5);
          expect(
            line.right,
            `${line.name} dentro da janela`
          ).toBeLessThanOrEqual(windowWidth);
        }
        await assertNoPageScroll(page);
      }
    );
  }
}

/** Where each link and each "·" is drawn, from the corner of the card, and the height of the card. */
async function readPlaces(page: Page) {
  const dots = await readDotBoxes(page);
  return page.evaluate(
    ([selector, boxes]) => {
      const card = document.querySelector(selector)?.getBoundingClientRect();
      const x = card?.left ?? 0;
      const y = card?.top ?? 0;
      const links = [...document.querySelectorAll(`${selector} a`)].map(
        (anchor) => anchor.getBoundingClientRect()
      );
      return [
        card?.height ?? 0,
        ...[...links, ...boxes].flatMap((box) => [
          box.left - x,
          box.top - y,
          box.width,
        ]),
      ];
    },
    [STRIP, dots] as const
  );
}

/** The sentence written as plain inline text, link, " · ", link, in the place of what the strip draws. */
function writeAsPlainText(page: Page) {
  return page.evaluate(
    ([selector, unbroken]) => {
      const text = document.querySelector(`${selector} > span:last-child`);
      const names = [...(text?.querySelectorAll("a") ?? [])].map(
        (anchor) => anchor.textContent ?? ""
      );
      text?.replaceChildren(
        ...names.flatMap((name, position) => {
          const anchor = document.createElement("a");
          anchor.textContent = name;
          if (name.length <= unbroken) {
            anchor.style.whiteSpace = "nowrap";
          }
          return position === 0 ? [anchor] : [" · ", anchor];
        })
      );
    },
    [STRIP, UNBROKEN_LINK_LENGTH] as const
  );
}

const ONE_LINE_CASES = [
  { store: FEW, width: 760 },
  { store: FEW, width: 1280 },
  { store: TWO_LINKS, width: 360 },
  { store: ALL_THREE, width: 1280 },
  { store: LOW_FIRST, width: 760 },
];

for (const { store, width } of ONE_LINE_CASES) {
  reflowTest(
    `a ${width} px com ${store.title}, a faixa em uma linha desenha cada pedaço onde o texto corrido desenharia`,
    async ({ page }) => {
      const links = await openStock(page, width, DEFAULT_FONT_PIXELS, store);
      await page.evaluate(() => document.fonts.ready);
      const tops = await links.evaluateAll((anchors) =>
        anchors.map((anchor) => anchor.getBoundingClientRect().top)
      );
      expect(Math.max(...tops) - Math.min(...tops)).toBeLessThanOrEqual(1);
      await expectNoDotAtTheEndsOfALine(
        page,
        store.texts.length,
        `${width} px`
      );
      const drawn = await readPlaces(page);
      await writeAsPlainText(page);
      const plain = await readPlaces(page);
      expect(drawn).toHaveLength(plain.length);
      for (const [index, place] of plain.entries()) {
        expect(
          Math.abs((drawn[index] ?? 0) - place),
          `medida ${index} (${drawn[index]} contra ${place})`
        ).toBeLessThanOrEqual(1);
      }
    }
  );
}
