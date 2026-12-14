/// <reference lib="dom" />
import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";

const ITEMS = "li[data-cause]";
const MAX_WIDTH = 640;
const SLACK = 0.5;
const HEIGHT = 900;
const REFUSED_SALE_CAUSE = "authorization_revoked";

/**
 * The page of attention is read at 40 rem (`max-w-read`): its title, the strip "Precisa de ação" and each card are at
 * most 640 px wide and sit at the left edge, and the reason of a refused sale wraps instead of running across the
 * window.
 */

async function seed(page: Page, name: string, expected: string) {
  await page.getByRole("button", { exact: true, name }).click();
  await expect(page.getByTestId("message")).toContainText(expected, {
    timeout: 15_000,
  });
}

async function openWithThreeRecords(page: Page, width: number) {
  await page.setViewportSize({ height: HEIGHT, width });
  await page.goto("/offline-attention-lab");
  await expect(
    page.getByRole("heading", { name: "Laboratório da atenção" })
  ).toBeVisible();
  await page.getByLabel("Usuário").fill(`user-${crypto.randomUUID()}`);
  await page.getByRole("button", { exact: true, name: "Abrir" }).click();
  await expect(page.getByTestId("message")).toContainText("Abrir: ok", {
    timeout: 15_000,
  });
  await seed(page, "Criar venda recusada por estoque", "Venda recusada: ok");
  await seed(page, "Criar produto recusado por SKU", "Produto recusado: ok");
  await seed(page, "Criar venda recusada por acesso", "Acesso revogado: ok");
  await expect(page.locator(ITEMS)).toHaveCount(3);
}

interface Measure {
  cards: { left: number; width: number }[];
  frameLeft: number;
  frameWidth: number;
  reasonLines: number;
  reasonRight: number;
  strip: { left: number; width: number } | null;
  title: { left: number; width: number };
}

function measure(page: Page) {
  return page.evaluate(
    ({ cause, selector }): Measure => {
      const box = (element: Element) => {
        const { left, width } = element.getBoundingClientRect();
        return { left, width };
      };
      const title = document.querySelector("#attention-title");
      if (title === null) {
        throw new Error("the page has no title");
      }
      const frame = title.closest("div.grid");
      if (frame === null) {
        throw new Error("the title has no frame");
      }
      const refused = document.querySelector(
        `${selector}[data-cause="${cause}"]`
      );
      const [reason] = [...(refused?.querySelectorAll("p") ?? [])].sort(
        (a, b) => (b.textContent?.length ?? 0) - (a.textContent?.length ?? 0)
      );
      if (!reason) {
        throw new Error("the refused sale has no reason");
      }
      const range = document.createRange();
      range.selectNodeContents(reason);
      const rects = [...range.getClientRects()];
      const tops = new Set(rects.map((rect) => Math.round(rect.top)));
      const strip = document.querySelector('[data-slot="action-strip"]');
      return {
        cards: [...document.querySelectorAll(selector)].map((item) => {
          const card = item.querySelector('[data-slot="card"]');
          if (card === null) {
            throw new Error("a record has no card");
          }
          return box(card);
        }),
        frameLeft: frame.getBoundingClientRect().left,
        frameWidth: frame.getBoundingClientRect().width,
        reasonLines: tops.size,
        reasonRight: Math.max(...rects.map((rect) => rect.right)),
        strip: strip === null ? null : box(strip),
        title: box(title),
      };
    },
    { cause: REFUSED_SALE_CAUSE, selector: ITEMS }
  );
}

for (const width of [800, 1024, 1280, 1600]) {
  test(`a ${width} px o título, a faixa e cada cartão medem no máximo 640 px, à esquerda`, async ({
    page,
  }) => {
    await openWithThreeRecords(page, width);
    const read = await measure(page);
    expect(read.frameWidth).toBeLessThanOrEqual(MAX_WIDTH + SLACK);
    expect(read.title.width).toBeLessThanOrEqual(MAX_WIDTH + SLACK);
    expect(read.title.left).toBeCloseTo(read.frameLeft, 0);
    expect(read.strip, "a faixa Precisa de ação está na página").not.toBeNull();
    expect(read.strip?.width).toBeLessThanOrEqual(MAX_WIDTH + SLACK);
    expect(read.strip?.left).toBeCloseTo(read.frameLeft, 0);
    expect(read.cards).toHaveLength(3);
    for (const card of read.cards) {
      expect(card.width).toBeLessThanOrEqual(MAX_WIDTH + SLACK);
      expect(card.left).toBeCloseTo(read.frameLeft, 0);
    }
  });
}

for (const width of [1280, 1600]) {
  test(`a ${width} px o motivo da venda recusada quebra em duas linhas ou mais e nenhuma passa de 640 px`, async ({
    page,
  }) => {
    await openWithThreeRecords(page, width);
    const read = await measure(page);
    expect(read.reasonLines).toBeGreaterThanOrEqual(2);
    expect(read.reasonRight - read.frameLeft).toBeLessThanOrEqual(
      MAX_WIDTH + SLACK
    );
  });
}
