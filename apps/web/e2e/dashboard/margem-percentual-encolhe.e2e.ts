/// <reference lib="dom" />
import { expect, test, type Page } from "@playwright/test";
import {
  card,
  CARD,
  COMPLETE_MONTH,
  FakeReportServer,
  type FixtureMonth,
  openDashboard,
} from "./shared";

/** Net sales of R$ 10,00 and goods of R$ 5.550,38: a margin of −55.403,80%, which is wider than the area of the number at 1280 px. */
const EXTREME_LOSS: FixtureMonth = {
  expenses: [],
  sales: [
    {
      anticipationFee: 0,
      cogs: 555_038,
      discount: 0,
      gross: 1000,
      itemLines: 1,
      items: 1,
      processingFee: 0,
      returns: 0,
      surcharge: 0,
    },
  ],
};

const LONG_MARGIN = /^[−-]55\.403,80%$/;

const SIZES = [
  { height: 800, width: 1280 },
  { height: 740, width: 360 },
] as const;

/** The size the card gives a figure that fits: the token itself, which is smaller under a coarse pointer. */
function tokenSize(page: Page) {
  return page.evaluate(() => {
    const probe = document.createElement("p");
    probe.style.fontSize = "var(--text-value-lg)";
    document.body.append(probe);
    const size = Number.parseFloat(getComputedStyle(probe).fontSize);
    probe.remove();
    return size;
  });
}

function marginFigure(page: Page) {
  const value = card(page, CARD.margin).locator("[data-kpi-value]");
  return value.evaluate((element) => {
    const area = element.closest("[data-kpi-headline]");
    const range = document.createRange();
    range.selectNodeContents(element);
    const text = range.getBoundingClientRect();
    return {
      areaRight: area?.getBoundingClientRect().right ?? 0,
      fontSize: Number.parseFloat(getComputedStyle(element).fontSize),
      overBox:
        Math.max(...[...range.getClientRects()].map((rect) => rect.bottom)) -
        element.getBoundingClientRect().bottom,
      right: text.right,
      scrollOverflow: area ? area.scrollWidth - area.clientWidth : 0,
    };
  });
}

test.describe("o percentual da Margem encolhe a letra para caber, como o dinheiro", () => {
  for (const { height, width } of SIZES) {
    test(`a ${width} px o percentual longo aparece inteiro, numa linha, com o "%" e sem rolagem no cartão`, async ({
      page,
    }) => {
      await page.setViewportSize({ height, width });
      const server = new FakeReportServer();
      server.fixture = { "2026-10": EXTREME_LOSS };
      await openDashboard(page, server);
      await page.evaluate(() => document.fonts.ready);
      const margin = card(page, CARD.margin);
      await expect(margin.locator("[data-kpi-value]")).toHaveText(LONG_MARGIN);
      const figure = await marginFigure(page);
      expect(figure.right).toBeLessThanOrEqual(figure.areaRight);
      expect(figure.overBox).toBeLessThan(figure.fontSize / 2);
      expect(figure.fontSize).toBeGreaterThanOrEqual(14);
      expect(figure.scrollOverflow).toBeLessThanOrEqual(0);
      if (width >= 1280 && !test.info().project.name.includes("mobile")) {
        expect(figure.fontSize).toBeLessThan(await tokenSize(page));
      }
    });
  }

  test("a 1280 px o percentual que já cabia fica no tamanho do token do cartão", async ({
    page,
  }) => {
    await page.setViewportSize({ height: 800, width: 1280 });
    const server = new FakeReportServer();
    server.fixture = { "2026-10": COMPLETE_MONTH };
    await openDashboard(page, server);
    await expect(card(page, CARD.margin)).toContainText("52,69%");
    const figure = await marginFigure(page);
    expect(figure.fontSize).toBe(await tokenSize(page));
    expect(figure.right).toBeLessThanOrEqual(figure.areaRight);
  });
});
