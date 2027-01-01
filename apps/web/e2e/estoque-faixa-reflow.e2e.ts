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
const LOW_FIRST_FEW = {
  counts: { '"cost":"unknown"': 1, '"stock":"low"': 3 },
  full: [],
  texts: ["3 itens com saldo baixo", "1 sem custo"],
  title: "saldo baixo em primeiro",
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
  /** Holds the answers of the counts and of the list while it is pending. */
  gate?: Promise<void> | undefined;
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
  await page.route("**/rpc/**", async (route) => {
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
      await store.gate;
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
  left: number;
  name: string;
  right: number;
}

/** Where each line of each link of the strip starts and ends, the card's inner edges (padding and border out) and the window's width. */
function readLines(page: Page) {
  return page.evaluate((selector) => {
    const card = document.querySelector(selector);
    const lines: { left: number; name: string; right: number }[] = [];
    for (const anchor of card?.querySelectorAll("a") ?? []) {
      for (const { left, right } of anchor.getClientRects()) {
        lines.push({ left, name: anchor.textContent ?? "", right });
      }
    }
    const style = card ? getComputedStyle(card) : null;
    const inset =
      Number.parseFloat(style?.paddingRight ?? "0") +
      Number.parseFloat(style?.borderRightWidth ?? "0");
    const insetLeft =
      Number.parseFloat(style?.paddingLeft ?? "0") +
      Number.parseFloat(style?.borderLeftWidth ?? "0");
    return {
      cardLeft: (card?.getBoundingClientRect().left ?? 0) + insetLeft,
      cardRight: (card?.getBoundingClientRect().right ?? 0) - inset,
      lines,
      windowWidth: window.innerWidth,
    };
  }, STRIP) as Promise<{
    cardLeft: number;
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
  /** The link the piece is drawn for, or -1 for a "·". */
  link: number;
}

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

// The Highlight API takes the ink away without touching the layout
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

// A covered "·" still has a box, so only the pixels tell whether it is seen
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

async function readDrawnLines(page: Page) {
  const dots = await readDotBoxes(page);
  const pieces: Piece[] = await page.evaluate((selector) => {
    const links = document.querySelectorAll(`${selector} a`);
    return [...links].flatMap((anchor, link) => {
      const range = document.createRange();
      range.selectNodeContents(anchor);
      return [...range.getClientRects()].map(
        ({ height, left, top, width }) => ({
          link,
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
      pieces.push({ ...box, link: -1 });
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
    const name = `${where}: a linha ${number + 1}`;
    expect(line[0]?.link, `${name} não começa em "·"`).not.toBe(-1);
    expect(line.at(-1)?.link, `${name} não termina em "·"`).not.toBe(-1);
    for (const [index, piece] of line.slice(1).entries()) {
      const before = line[index]?.link ?? -1;
      // two links side by side without a seen "·" between them would also mean that no "·" is ever detected
      expect(
        before === -1 || piece.link === -1 || before === piece.link,
        `${name} mostra o "·" entre dois links`
      ).toBe(true);
    }
  }
}

const NARROW_CASES = [
  { fontPixels: DEFAULT_FONT_PIXELS, width: 320 },
  { fontPixels: DEFAULT_FONT_PIXELS, width: 360 },
  { fontPixels: 20, width: 320 },
  { fontPixels: 20, width: 360 },
];

for (const store of [FEW, ALL_THREE, LOW_FIRST, LOW_FIRST_FEW]) {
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
        const { cardLeft, cardRight, lines, windowWidth } =
          await readLines(page);
        for (const line of lines) {
          expect(
            line.left,
            `${line.name} fora da capa à esquerda`
          ).toBeGreaterThanOrEqual(cardLeft - 1.5);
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

function writeAsPlainText(page: Page) {
  return page.evaluate(
    ([selector, unbroken]) => {
      const text = document.querySelector<HTMLElement>(
        `${selector} > span:last-child`
      );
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
      return { links: names.length, read: text?.innerText };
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
  { store: LOW_FIRST_FEW, width: 760 },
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
      const text = page.locator(`${STRIP} > span:last-child`);
      // the "·" and the count are glued with no-break spaces, which read and copy as spaces
      const read = (await text.innerText()).replaceAll("\u00a0", " ");
      const written = await writeAsPlainText(page);
      expect({
        ...written,
        read: written.read?.replaceAll("\u00a0", " "),
      }).toEqual({ links: store.texts.length, read });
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

const CAP_CASES = [
  {
    after: "100 ou mais com saldo baixo",
    before: "100 com saldo baixo",
    counts: { '"stock":"low"': PAGE_SIZE, '"stock":"without_stock"': 1 },
    marker: '"stock":"low"',
    texts: ["1 item sem saldo", "100 com saldo baixo"],
    title: "saldo baixo depois de outro link",
  },
  {
    after: "100 ou mais sem custo",
    before: "100 sem custo",
    counts: { '"cost":"unknown"': PAGE_SIZE, '"stock":"without_stock"': 1 },
    marker: '"cost":"unknown"',
    texts: ["1 item sem saldo", "100 sem custo"],
    title: "sem custo depois de outro link",
  },
  {
    after: "100 ou mais itens com saldo baixo",
    before: "100 itens com saldo baixo",
    counts: { '"cost":"unknown"': 1, '"stock":"low"': PAGE_SIZE },
    marker: '"stock":"low"',
    texts: ["100 itens com saldo baixo", "1 sem custo"],
    title: "saldo baixo em primeiro",
  },
];

/** Reads the counts again ("Atualizar") with the focus put on the link before the answer arrives. */
async function readAgainWithFocusOn(page: Page, store: Store, name: string) {
  let answer: () => void = () => undefined;
  store.gate = new Promise((resolve) => {
    answer = resolve;
  });
  await page.getByRole("button", { name: "Atualizar" }).click();
  const link = page.locator(`${STRIP} a`, { hasText: name });
  await link.focus();
  await expect(link).toBeFocused();
  const handle = await link.elementHandle();
  answer();
  return handle;
}

for (const width of [360, 1280]) {
  for (const { after, before, counts, marker, texts, title } of CAP_CASES) {
    reflowTest(
      `a ${width} px, ${title}: o link com foco é o mesmo quando a contagem passa a '100 ou mais' e volta`,
      async ({ page }) => {
        const store: Store = { counts, full: [], texts, title };
        await openStock(page, width, DEFAULT_FONT_PIXELS, store);
        const links = page.locator(`${STRIP} a`);

        store.full = [marker];
        const first = await readAgainWithFocusOn(page, store, before);
        await expect(links.filter({ hasText: after })).toHaveCount(1);
        expect(
          await first?.evaluate((node) => node === document.activeElement)
        ).toBe(true);

        store.full = [];
        const second = await readAgainWithFocusOn(page, store, after);
        await expect(links.filter({ hasText: before })).toHaveCount(1);
        expect(
          await second?.evaluate((node) => node === document.activeElement)
        ).toBe(true);
      }
    );
  }
}
