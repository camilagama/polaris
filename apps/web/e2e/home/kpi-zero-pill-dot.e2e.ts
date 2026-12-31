/// <reference lib="dom" />

import type { Locator } from "@playwright/test";
import { expect, test } from "@playwright/test";
import {
  addDays,
  choosePeriod,
  DAY,
  FakeServer,
  NOON,
  openHome,
  region,
  SOLD,
  settled,
} from "./shared";

const TODAY = new Date(NOON).toISOString().slice(0, 10);

const WIDTHS = [360, 1280] as const;

/**
 * Today and the three Fridays before it sell `cents` each. The fourth Friday back keeps 10.000 (the mean "Vendas hoje"
 * compares with), and days 1 to 23 of the previous month add up to 40.000, what this month has with `cents` at 10.000.
 */
const fridays = (cents: number) =>
  new FakeServer({
    ...SOLD,
    days: {
      [addDays(TODAY, -49)]: [20_000, 4],
      [addDays(TODAY, -42)]: [20_000, 4],
      [addDays(TODAY, -28)]: [10_000, 2],
      [addDays(TODAY, -21)]: [cents, 2],
      [addDays(TODAY, -14)]: [cents, 2],
      [addDays(TODAY, -7)]: [cents, 2],
      [TODAY]: [cents, 2],
    },
    soldWithoutCost: 0,
  });

/** What is drawn after the chip of a tile, and the room from the chip to the count beside it. */
async function afterChip(tile: Locator) {
  await settled(tile.page());
  return await tile.evaluate((card) => {
    const chip = card.querySelector("[data-kpi-delta]");
    const row = card.querySelector("[data-kpi-chip-row]");
    const count = row?.nextSibling;
    if (!(chip && row && count)) {
      throw new Error("o cartão não tem a mudança e a contagem");
    }
    const range = document.createRange();
    range.selectNodeContents(count);
    const written = range.getBoundingClientRect();
    const box = chip.getBoundingClientRect();
    return {
      count: count.textContent,
      dot: getComputedStyle(row, "::after").content,
      gap: written.left - box.right,
      sameLine: written.top < box.bottom && written.bottom > box.top,
    };
  });
}

test.describe("o ponto entre a mudança e a contagem (cartões do Início)", () => {
  for (const width of WIDTHS) {
    test(`pílula "0,0%" a ${width} px: nenhum ponto antes da contagem, e o vão é o da pílula "+30,0%"`, async ({
      page,
    }) => {
      await page.setViewportSize({ height: 800, width });
      const server = fridays(10_000);
      await openHome(page, server);
      const today = region(page, "Vendas hoje");
      const month = region(page, "Vendas em outubro");

      for (const [tile, count] of [
        [today, "2 vendas"],
        [month, "8 vendas"],
      ] as const) {
        // biome-ignore lint/performance/noAwaitInLoops: one tile after the other on the same page
        await expect(tile.locator("[data-kpi-delta=flat]")).toContainText(
          "0,0%"
        );
        const seen = await afterChip(tile);
        expect(seen.count).toBe(count);
        expect(seen.dot).toBe("none");
        expect(seen.sameLine).toBe(true);
      }
      const flat = await afterChip(month);

      server.scenario = fridays(13_000).scenario;
      await page.reload();
      await expect(month.locator("[data-kpi-delta=up]")).toContainText(
        "+30,0%"
      );
      const up = await afterChip(month);
      expect(up.sameLine).toBe(true);
      expect(
        Math.abs(flat.gap - up.gap),
        `"0,0%" ${flat.gap} px, "+30,0%" ${up.gap} px`
      ).toBeLessThanOrEqual(1);
    });

    test(`frase "igual a setembro" a ${width} px: o ponto continua antes da contagem`, async ({
      page,
    }) => {
      await page.setViewportSize({ height: 800, width });
      // 13 days later it is November: "Mês passado" is October, against September
      const server = new FakeServer({
        ...SOLD,
        days: {
          [addDays(TODAY, -43)]: [40_000, 8],
          [addDays(TODAY, -13)]: [40_000, 8],
        },
        soldWithoutCost: 0,
      });
      await openHome(page, server, NOON + 13 * DAY);
      await choosePeriod(page, "Mês passado");
      const month = region(page, "Vendas em outubro");
      await expect(month.locator("[data-kpi-delta=flat]")).toHaveText(
        "igual a setembro"
      );
      const seen = await afterChip(month);
      expect(seen.count).toBe("8 vendas");
      expect(seen.dot).toBe('"·"');
    });
  }
});
