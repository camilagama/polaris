/// <reference lib="dom" />
import { expect, type Page, test } from "@playwright/test";
import {
  chain,
  FakeReportServer,
  type FixtureMonth,
  openDashboard,
  settled,
} from "./dashboard/shared";
import {
  assertNoPageScroll,
  expectReflowFont,
  openReflowViewport,
  reflowTest,
  skipOutsideChromium,
} from "./reflow";

/**
 * The legend of "Para onde vão os custos": the value and the percent of a part stay together, and no line of it starts or
 * ends with the "·" between two pieces. Measured on the glyphs, so a "·" cut away by the box of the legend does not count.
 */
skipOutsideChromium();

type Sale = FixtureMonth["sales"][number];

const SALE: Sale = {
  anticipationFee: 0,
  cogs: 741_502,
  discount: 0,
  gross: 2_000_000,
  itemLines: 1,
  items: 1,
  processingFee: 54_730,
  returns: 0,
  surcharge: 0,
};

const month = (expense: number, ...sales: Sale[]): FixtureMonth => ({
  expenses: [{ amount: expense, linked: false }],
  sales,
});

const CASES = {
  "com o valor das mercadorias desconhecido": {
    fixture: month(
      123_456_789,
      { ...SALE, cogs: null, processingFee: 123_456_789 },
      { ...SALE, cogs: null, processingFee: null }
    ),
    hidden: false,
    texts: [
      "Mercadorias·—sem valorsem custo conhecido",
      "Taxas·R$ 1.234.567,89*incompleto",
      "Despesas·R$ 1.234.567,89",
    ],
  },
  "com os valores da captura": {
    fixture: month(213_962, SALE),
    hidden: false,
    texts: [
      "Mercadorias·R$ 7.415,02·73%",
      "Taxas·R$ 547,30·6%",
      "Despesas·R$ 2.139,62·21%",
    ],
  },
  "com os valores escondidos": {
    fixture: month(213_962, SALE),
    hidden: true,
    texts: [
      "Mercadorias·R$ ••••valor escondido·••%",
      "Taxas·R$ ••••valor escondido·••%",
      "Despesas·R$ ••••valor escondido·••%",
    ],
  },
  "com partes incompletas": {
    fixture: month(
      213_962,
      { ...SALE, processingFee: null },
      { ...SALE, cogs: null }
    ),
    hidden: false,
    texts: [
      "Mercadorias·R$ 7.415,02·73%*incompleto",
      "Taxas·R$ 547,30·6%*incompleto",
      "Despesas·R$ 2.139,62·21%",
    ],
  },
  "com R$ 12.345,67": {
    fixture: month(1_234_567, { ...SALE, cogs: 1_234_567 }),
    hidden: false,
    texts: [
      "Mercadorias·R$ 12.345,67·49%",
      "Taxas·R$ 547,30·2%",
      "Despesas·R$ 12.345,67·49%",
    ],
  },
} as const;

type Case = (typeof CASES)[keyof typeof CASES];

/** An amount so long that it does not fit a line of 320 px beside its percent. */
const TOO_LONG_FOR_A_PAIR: Case["fixture"] = month(12_345_678_901_234, {
  ...SALE,
  cogs: 12_345_678_901_234,
});

const legend = (page: Page) =>
  chain(page).getByText("Para onde vão os custos").locator("..");

async function openLegend(
  page: Page,
  { fixture, hidden }: Pick<Case, "fixture" | "hidden">
) {
  if (hidden) {
    await page.addInitScript(() => {
      window.localStorage.setItem("polaris-valores", "escondidos");
    });
  }
  const server = new FakeReportServer();
  server.fixture = { "2026-10": fixture };
  await openDashboard(page, server);
  await expect(legend(page).locator("li")).toHaveCount(3);
  await page.evaluate(() => document.fonts.ready);
  await settled(page);
}

type Kind = "dot" | "mark" | "name" | "percent" | "value";

interface Piece {
  center: number;
  kind: Kind;
  left: number;
  right: number;
  text: string;
  /** Nothing of it is cut by a box above it. */
  whole: boolean;
}

interface Part {
  center: number;
  height: number;
  left: number;
  /** The pieces the eye sees, in the order of the text. */
  pieces: Piece[];
  right: number;
  text: string;
  /** What a sighted person has to find in the item: its text without the words for the screen reader and the "·". */
  written: string;
}

/** Each item of the legend with the boxes of its words, the cut-away ones left out. */
function parts(page: Page): Promise<Part[]> {
  return legend(page)
    .locator("li")
    .evaluateAll((items) =>
      items.map((item) => {
        const marked: [string, Kind][] = [
          ["[data-part-percent],[data-masked-percent]", "percent"],
          [".text-warning", "mark"],
          [".font-medium", "value"],
        ];
        const kindOf = (parent: Element): Kind =>
          marked.find(([selector]) => parent.closest(selector))?.[1] ??
          (parent.textContent === "·" ? "dot" : "name");
        /** The horizontal span of a box after every cut above it: a scroll box cuts both sides, a clip path the left one. */
        const visibleSpan = (parent: Element, glyphs: DOMRect) => {
          const above = [item, ...item.querySelectorAll("*")].filter((at) =>
            at.contains(parent)
          );
          const scrolls = above.filter(
            (at) => getComputedStyle(at).overflowX !== "visible"
          );
          const clipped = above.filter(
            (at) => getComputedStyle(at).clipPath !== "none"
          );
          const lefts = [...scrolls, ...clipped].map(
            (at) => at.getBoundingClientRect().left
          );
          const rights = scrolls.map((at) => at.getBoundingClientRect().right);
          return {
            left: Math.max(glyphs.left, ...lefts),
            right: Math.min(glyphs.right, ...rights),
          };
        };
        const piecesOf = (node: Node): Piece[] => {
          const parent = node.parentElement as Element;
          const range = document.createRange();
          range.selectNodeContents(node);
          return [...range.getClientRects()].flatMap((box) => {
            const { left, right } = visibleSpan(parent, box);
            if (right - left <= 0.5) {
              return [];
            }
            return [
              {
                center: (box.top + box.bottom) / 2,
                kind: kindOf(parent),
                left: box.left,
                right: box.right,
                text: node.textContent ?? "",
                whole: right - left > box.width - 0.5,
              },
            ];
          });
        };
        const texts: Node[] = [];
        const walker = document.createTreeWalker(item, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          texts.push(node);
        }
        const pieces = texts
          .filter((node) => !node.parentElement?.closest(".sr-only"))
          .flatMap(piecesOf);
        const itemBox = item.getBoundingClientRect();
        const copy = item.cloneNode(true) as Element;
        for (const spoken of copy.querySelectorAll(".sr-only")) {
          spoken.remove();
        }
        return {
          center: (itemBox.top + itemBox.bottom) / 2,
          height: itemBox.height,
          left: itemBox.left,
          pieces,
          right: itemBox.right,
          text: item.textContent ?? "",
          written: (copy.textContent ?? "").replace(/[\s·]/g, ""),
        };
      })
    );
}

/** The pieces grouped by the line they are on: a new line starts half a line below. */
function lines(part: Part): Piece[][] {
  const found: Piece[][] = [];
  for (const piece of [...part.pieces].sort((a, b) => a.center - b.center)) {
    const line = found.at(-1);
    if (line && piece.center - (line[0]?.center ?? 0) < 8) {
      line.push(piece);
    } else {
      found.push([piece]);
    }
  }
  return found.map((line) => line.sort((a, b) => a.left - b.left));
}

/** Every word of the item is on the screen: none went wholly behind the cut. */
function expectAllSeen(part: Part, label: string) {
  const seen = part.pieces
    .filter((piece) => piece.kind !== "dot")
    .map((piece) => piece.text)
    .join("");
  expect(seen.replace(/\s/g, ""), `${label}: o que se vê`).toBe(part.written);
}

function expectNoDotAtTheEnds(part: Part, label: string) {
  for (const row of lines(part)) {
    expect(row.at(0)?.kind, `${label}: linha que começa`).not.toBe("dot");
    expect(row.at(-1)?.kind, `${label}: linha que termina`).not.toBe("dot");
    for (const [index, piece] of row.entries()) {
      const before = row[index - 1];
      if (
        piece.kind === "percent" &&
        before &&
        before.kind !== "percent" &&
        piece.text !== "%"
      ) {
        expect(before.kind, `${label}: ponto antes do percentual`).toBe("dot");
      }
    }
  }
}

function expectPairTogether(part: Part, label: string) {
  const rows = lines(part);
  const rowOf = (kind: Kind) =>
    rows.flatMap((row, index) =>
      row.some((piece) => piece.kind === kind) ? [index] : []
    );
  expectNoDotAtTheEnds(part, label);
  expectAllSeen(part, label);
  for (const piece of part.pieces.filter((each) => each.kind !== "dot")) {
    expect(piece.whole, `${label}: ${piece.kind} cortado`).toBe(true);
    expect(piece.right, `${label}: ${piece.kind} fora`).toBeLessThanOrEqual(
      part.right + 0.5
    );
  }
  const value = rowOf("value");
  expect(new Set(value).size, `${label}: valor numa linha só`).toBe(1);
  const percent = rowOf("percent");
  if (percent.length > 0) {
    expect(percent[0], `${label}: percentual na linha do valor`).toBe(value[0]);
  }
  if (part.text.includes("*")) {
    const asterisk = rows.findIndex((row) =>
      row.some((piece) => piece.kind === "mark")
    );
    expect(asterisk, `${label}: asterisco junto`).toBe(value[0]);
  }
}

test.describe("a legenda dos custos com a letra do navegador em 20 px", () => {
  for (const width of [320, 360]) {
    for (const [name, data] of Object.entries(CASES)) {
      reflowTest(
        `a ${width} px, ${name}, o percentual fica com o valor e nenhuma linha tem o ponto na ponta`,
        async ({ page }) => {
          await openReflowViewport(page, { width });
          await openLegend(page, data);
          await expectReflowFont(page);

          const found = await parts(page);
          expect(found.map((part) => part.text)).toEqual(data.texts);
          for (const part of found) {
            expectPairTogether(part, part.text);
          }
          await assertNoPageScroll(page);
        }
      );
    }
  }

  reflowTest(
    "a 320 px, um valor que não cabe junto do percentual quebra entre os dois, sem ponto na ponta",
    async ({ page }) => {
      await openReflowViewport(page, { width: 320 });
      await openLegend(page, { fixture: TOO_LONG_FOR_A_PAIR, hidden: false });
      await expectReflowFont(page);

      const found = await parts(page);
      const goods = found[0] as Part;
      const lineOf = (kind: Kind) =>
        lines(goods).findIndex((row) => row.some((each) => each.kind === kind));
      expect(lineOf("percent")).toBeGreaterThan(lineOf("value"));
      for (const part of found) {
        expectNoDotAtTheEnds(part, part.text);
        expectAllSeen(part, part.text);
      }
    }
  );
});

/** The text nodes of one word ("73" and "%") read as one piece. */
function words(pieces: readonly Piece[]): Piece[] {
  const found: Piece[] = [];
  for (const piece of pieces) {
    const before = found.at(-1);
    if (before && before.kind === piece.kind && piece.kind !== "dot") {
      found[found.length - 1] = { ...before, right: piece.right };
    } else {
      found.push(piece);
    }
  }
  return found;
}

/** The dot of 8 px, then every piece 6 px after the one before; the next item of the same row 16 px after. */
const BULLET = 8;
const GAP = 6;
const BETWEEN_PARTS = 16;

function expectOneRow(part: Part) {
  expect(lines(part), `${part.text}: uma linha`).toHaveLength(1);
  expectAllSeen(part, part.text);
  expect(part.height, `${part.text}: altura`).toBeCloseTo(20, 0);
  let at = part.left + BULLET + GAP;
  for (const piece of words(part.pieces)) {
    expect(
      Math.abs(piece.left - at),
      `${part.text}: ${piece.kind} em ${piece.left - part.left} px, esperado em ${at - part.left} px`
    ).toBeLessThanOrEqual(1);
    expect(
      Math.abs(piece.center - part.center),
      `${part.text}: ${piece.kind} na altura da linha`
    ).toBeLessThanOrEqual(1);
    at += piece.right - piece.left + GAP;
  }
}

test.describe("a legenda dos custos que cabe numa linha, com a letra em 16 px", () => {
  for (const width of [360, 1280]) {
    for (const [name, data] of Object.entries(CASES)) {
      test(`a ${width} px, ${name}, cada pedaço fica a 6 px do anterior`, async ({
        page,
      }) => {
        await page.setViewportSize({ height: 800, width });
        await openLegend(page, data);

        const found = await parts(page);
        expect(found.map((part) => part.text)).toEqual(data.texts);
        for (const part of found) {
          expectOneRow(part);
        }
        if (width === 1280) {
          for (const [index, part] of found.slice(1).entries()) {
            const before = found[index] as Part;
            if (Math.abs(part.center - before.center) > 1) {
              // the next row of parts starts where the first one does
              expect(
                Math.abs(part.left - (found[0] as Part).left),
                `${part.text}: começo da linha`
              ).toBeLessThanOrEqual(1);
              continue;
            }
            const last = before.pieces.at(-1) as Piece;
            expect(
              Math.abs(part.left - (last.right + BETWEEN_PARTS)),
              `${part.text}: distância da parte anterior`
            ).toBeLessThanOrEqual(1);
          }
        }
      });
    }
  }
});
