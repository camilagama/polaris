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
 * The support line of a stock row, "Variante · SKU código": the dot shows only between the two on one line. When the
 * SKU box moves to the next line, no line starts or ends with the dot.
 */
skipOutsideChromium();

const NOW = new Date("2026-10-14T12:00:00-03:00");
const VARIANT = "Azul-marinho / M";
const SKU = "CAM-AZM-M";
const WIDER_THAN_THE_LINE = "X".repeat(48);

const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};

interface Item {
  sku: string;
  variant: string;
}

const LONG_VARIANT: Item[] = [{ sku: SKU, variant: "Azul-marinho" }];
const SWEEP_ROWS = 40;

/** One variant per length, so that at some of them the line ends right before, at and right after the dot. */
const SWEEP: Item[] = Array.from({ length: SWEEP_ROWS }, (_, index) => ({
  sku: SKU,
  variant: Array.from({ length: index + 2 }, (__, at) =>
    at % 5 === 4 ? " " : "a"
  )
    .join("")
    .trim(),
}));

const entry = ({ sku, variant }: Item, index: number) => ({
  isDefaultVariant: false,
  listPrice: "50.00",
  movingAverageCost: "62.400000",
  productId: `0199c2d0-0000-7000-8000-00000000${1000 + index}`,
  productName: "Camiseta básica de algodão",
  productStatus: "active",
  quantity: 24,
  sku,
  updatedAt: NOW.toISOString(),
  values: [
    { optionName: "cor", optionValueName: variant },
    { optionName: "tamanho", optionValueName: "M" },
  ],
  variantId: `0199c2d0-0000-7000-8000-00000000${2000 + index}`,
  version: 1,
});

const rpc = (json: unknown) => ({
  body: JSON.stringify({ json, meta: [] }),
  contentType: "application/json",
  headers: { ...WORKER_MARK },
});

async function openStock(
  page: Page,
  width: number,
  fontPixels: number,
  items: readonly Item[] = LONG_VARIANT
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
  const answers: Record<string, unknown> = {
    "inventory/listBalances": {
      entries: items.map(entry),
      nextCursor: null,
    },
    "organization/listMine": { organizations: [ORGANIZATION] },
    "stockSettings/get": { lowStockThreshold: 2 },
  };
  await page.route("**/rpc/**", (route) => {
    const procedure = new URL(route.request().url()).pathname.replace(
      "/rpc/",
      ""
    );
    const found = answers[procedure];
    return found === undefined
      ? route.abort("internetdisconnected")
      : route.fulfill(rpc(found));
  });
  await page.goto("/inventory");
  await expect(page.locator("li p .font-mono")).toHaveCount(items.length);
  await expectReflowFont(page, fontPixels);
  await page.evaluate(() => document.fonts.ready);
}

/**
 * Every support line with a SKU as it is painted. A dot counts as painted unless the line clips sideways and the whole
 * dot is outside the box of the line.
 */
function supportLines(page: Page) {
  return page.evaluate(() =>
    [...document.querySelectorAll("li p")]
      .filter((line) => line.querySelector(".font-mono"))
      .map((line) => {
        const code = line.querySelector(".font-mono");
        const skuBox = code?.parentElement;
        const first = line.firstChild;
        if (!(code && skuBox && first)) {
          throw new Error("a support line lost its variant or its SKU box");
        }
        const rectsOf = (node: Node, start: number, end: number) => {
          const range = document.createRange();
          range.setStart(node, start);
          range.setEnd(node, end);
          return [...range.getClientRects()].map(
            ({ bottom, left, right, top }) => ({ bottom, left, right, top })
          );
        };
        const box = line.getBoundingClientRect();
        const clips = getComputedStyle(line).overflowX !== "visible";
        const dots: ReturnType<typeof rectsOf> = [];
        const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const at = (node.textContent ?? "").indexOf("·");
          if (at >= 0) {
            dots.push(...rectsOf(node, at, at + 1));
          }
        }
        const codeText = document.createRange();
        codeText.selectNodeContents(code);
        const codeRects = [...codeText.getClientRects()];
        const sku = skuBox.getBoundingClientRect();
        return {
          codeInside: codeRects.every(
            (rect) =>
              rect.left >= box.left - 0.5 && rect.right <= box.right + 0.5
          ),
          codeLines: new Set(codeRects.map((rect) => Math.round(rect.top)))
            .size,
          paintedDots: dots.filter(
            (dot) =>
              !(
                clips &&
                (dot.right <= box.left + 0.5 || dot.left >= box.right - 0.5)
              )
          ),
          sku: {
            fromLineStart: sku.left - box.left,
            left: sku.left,
            top: sku.top,
          },
          text: line.textContent ?? "",
          variant: rectsOf(first, 0, first.textContent?.length ?? 0),
        };
      })
  );
}

/** Dots a screen reader or the eye would miss: out of the accessibility tree, invisible or off the line's colour. */
function mutedDots(page: Page) {
  return page.evaluate(
    () =>
      [...document.querySelectorAll("li p span")].filter((span) => {
        const line = span.closest("p");
        if (!(line && span.textContent?.trim() === "·")) {
          return false;
        }
        const style = getComputedStyle(span);
        return (
          span.closest('[aria-hidden="true"]') !== null ||
          style.visibility !== "visible" ||
          style.color !== getComputedStyle(line).color
        );
      }).length
  );
}

async function supportLine(page: Page) {
  const [line] = await supportLines(page);
  if (!line) {
    throw new Error("the support line with the SKU is not on the screen");
  }
  return line;
}

reflowTest(
  "a 320 px com letra de 20 px a variante fica numa linha e o SKU na outra, sem ponto em nenhuma ponta",
  async ({ page }) => {
    await openStock(page, 320, 20);
    const line = await supportLine(page);
    expect(line.text, "o texto lido não muda").toBe(`${VARIANT} · SKU ${SKU}`);
    expect(line.variant, "a variante numa linha só").toHaveLength(1);
    expect(line.sku.top, "o SKU desce para a linha de baixo").toBeGreaterThan(
      (line.variant[0]?.bottom ?? Number.POSITIVE_INFINITY) - 1
    );
    expect(line.paintedDots, "nenhum ponto desenhado").toEqual([]);
    await assertNoPageScroll(page);
  }
);

for (const [width, fontPixels] of [
  [320, 16],
  [360, 16],
  [760, 16],
  [1280, 16],
] as const) {
  reflowTest(
    `a ${width} px com letra de ${fontPixels} px a variante e o SKU ficam na mesma linha, com o ponto entre os dois`,
    async ({ page }) => {
      await openStock(page, width, fontPixels);
      const line = await supportLine(page);
      expect(line.variant).toHaveLength(1);
      expect(await mutedDots(page), "o ponto é visto e lido").toBe(0);
      expect(line.paintedDots).toHaveLength(1);
      const [variant] = line.variant;
      const [dot] = line.paintedDots;
      if (!(variant && dot)) {
        throw new Error("the variant or the dot was not measured");
      }
      expect(line.sku.top, "o SKU na linha da variante").toBeLessThan(
        variant.bottom - 1
      );
      expect(dot.top, "o ponto na linha da variante").toBeLessThan(
        variant.bottom - 1
      );
      expect(dot.left).toBeGreaterThanOrEqual(variant.right);
      expect(dot.right).toBeLessThanOrEqual(line.sku.left);
    }
  );
}

reflowTest(
  "a 320 px com letra de 20 px um SKU mais largo que a linha aparece inteiro, sem ponto e sem rolagem lateral",
  async ({ page }) => {
    await openStock(page, 320, 20, [
      { sku: WIDER_THAN_THE_LINE, variant: "Azul-marinho" },
    ]);
    const line = await supportLine(page);
    expect(line.codeLines, "o código quebra por dentro").toBeGreaterThan(1);
    expect(line.codeInside, "nenhum pedaço do código fora da linha").toBe(true);
    expect(line.paintedDots).toEqual([]);
    await assertNoPageScroll(page);
  }
);

reflowTest(
  "a 320 px com letra de 20 px, em qualquer comprimento de variante, nenhuma linha começa nem termina em ponto",
  async ({ page }) => {
    await openStock(page, 320, 20, SWEEP);
    const lines = await supportLines(page);
    expect(lines).toHaveLength(SWEEP_ROWS);
    let together = 0;
    let apart = 0;
    for (const line of lines) {
      const end = line.variant.at(-1);
      if (!end) {
        throw new Error(`the variant was not measured: ${line.text}`);
      }
      const [dot, ...more] = line.paintedDots;
      expect(more, line.text).toEqual([]);
      if (line.sku.top < end.bottom - 1) {
        together += 1;
        expect(
          dot?.left,
          `ponto depois da variante: ${line.text}`
        ).toBeDefined();
        expect(dot?.left ?? 0).toBeGreaterThanOrEqual(end.right);
        expect(dot?.right ?? 0).toBeLessThanOrEqual(line.sku.left);
        expect(dot?.top ?? 0).toBeLessThan(end.bottom - 1);
      } else {
        apart += 1;
        expect(dot, `sem ponto quando o SKU desce: ${line.text}`).toBe(
          undefined
        );
        expect(
          Math.abs(line.sku.fromLineStart),
          `o SKU começa a linha de baixo: ${line.text}`
        ).toBeLessThan(1);
      }
    }
    expect(
      together,
      "sem linhas juntas a varredura não prova nada"
    ).toBeGreaterThan(0);
    expect(apart, "sem SKU descido a varredura não prova nada").toBeGreaterThan(
      0
    );
    await assertNoPageScroll(page);
  }
);
