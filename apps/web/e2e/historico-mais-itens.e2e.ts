/// <reference lib="dom" />
import type { Page, Route } from "@playwright/test";
import { expect } from "@playwright/test";
import {
  assertNoPageScroll,
  assertNothingClipped,
  expectReflowFont,
  openReflowViewport,
  reflowTest,
  skipOutsideChromium,
} from "./reflow";
import { serveLabWorker, WORKER_MARK } from "./worker-mark";

/**
 * "e mais N itens" beside the name of the first item sold, in a line of the Histórico: it drops to the line below when
 * the name would be left with less than 8 rem, and otherwise stays beside the name, which is cut at its end. The name
 * here is wider than the line at every window, so the cut alone never decides where the count goes. 435 and 450 px of
 * window sit just under and just over the 8 rem at the default font.
 */
skipOutsideChromium();

const NOW = "2026-10-14T12:00:00.000Z";
const NAME_FLOOR_REM = 8;
const ITEM_NAME =
  "Relógio de pulso analógico com pulseira de couro legítimo, caixa de aço escovado, vidro de safira e resistência à água — Marrom café";
const OTHERS = "e mais 11 itens";

const SALE = {
  cancelledAt: null,
  confirmedAt: "2026-10-14T12:00:01.000Z",
  customerId: null,
  customerName: null,
  firstItemLabel: ITEM_NAME,
  hasReturns: false,
  id: "0199c2d0-0000-7000-8000-000000001001",
  itemCount: 12,
  occurredAt: "2026-10-14T12:00:00.000Z",
  occurredOn: "2026-10-14",
  paymentMethod: "bank_transfer",
  status: "confirmed",
  totalDue: "12345.67",
};

async function openHistory(page: Page, fontPixels: number, width: number) {
  await openReflowViewport(page, { fontPixels, width });
  await page.clock.setFixedTime(new Date(NOW));
  await page.route("**/rpc/sale/list", (route: Route) =>
    route.fulfill({
      body: JSON.stringify({
        json: { hasMore: false, sales: [SALE] },
        meta: [],
      }),
      contentType: "application/json",
      headers: { ...WORKER_MARK },
    })
  );
  await serveLabWorker(page);
  await page.goto("/offline-screens-lab?screen=history");
  await page.getByLabel("Usuário").fill(`user-${crypto.randomUUID()}`);
  await page.getByRole("button", { exact: true, name: "Iniciar" }).click();
  await expect(
    page.getByRole("heading", { exact: true, name: "Histórico de vendas" })
  ).toBeVisible({ timeout: 20_000 });
  await expect(page.locator("[data-list-total]")).toBeVisible();
  await expectReflowFont(page, fontPixels);
  // the widths next to the 8 rem are measured with the face of the app, not the fallback's
  await page.evaluate(() => document.fonts.ready);
  return page.getByRole("list", { exact: true, name: "Vendas" });
}

/** Where the name and the count sit, and what the line leaves for the name when the count is beside it. */
function soldItems(page: Page) {
  return page.locator("[data-items]").evaluate((line) => {
    const [name, others] = [...line.children] as HTMLElement[];
    if (!(name && others)) {
      throw new Error("the line has no name and count");
    }
    const box = line.getBoundingClientRect();
    const nameBox = name.getBoundingClientRect();
    const othersBox = others.getBoundingClientRect();
    const gap = Number.parseFloat(getComputedStyle(line).columnGap);
    return {
      leftForName: box.width - othersBox.width - gap,
      nameBottom: nameBox.bottom,
      nameCut: name.scrollWidth > name.clientWidth,
      nameRight: nameBox.right,
      nameTop: nameBox.top,
      nameWidth: nameBox.width,
      othersLeft: othersBox.left,
      othersTop: othersBox.top,
    };
  });
}

async function expectWholeCount(page: Page) {
  const list = page.getByRole("list", { exact: true, name: "Vendas" });
  await expect(list.getByText(OTHERS, { exact: true })).toBeVisible();
  await assertNothingClipped(list, {
    skip: "[data-items] > span:first-child",
  });
  await assertNoPageScroll(page);
}

for (const { fontPixels, width } of [
  { fontPixels: 16, width: 360 },
  { fontPixels: 16, width: 435 },
  { fontPixels: 20, width: 320 },
]) {
  reflowTest(
    `a ${width} px com letra de ${fontPixels} px sobram menos de 8 rem para o nome: "e mais N itens" desce e aparece inteiro`,
    async ({ page }) => {
      await openHistory(page, fontPixels, width);
      await expectWholeCount(page);
      const line = await soldItems(page);
      expect(line.leftForName).toBeLessThan(NAME_FLOOR_REM * fontPixels);
      expect(line.othersTop).toBeGreaterThanOrEqual(line.nameBottom - 0.5);
      expect(line.othersLeft).toBeLessThan(line.nameRight);
    }
  );
}

for (const { fontPixels, width } of [
  { fontPixels: 16, width: 450 },
  { fontPixels: 16, width: 800 },
  { fontPixels: 20, width: 800 },
]) {
  reflowTest(
    `a ${width} px com letra de ${fontPixels} px sobram 8 rem ou mais para o nome: "e mais N itens" fica na mesma linha`,
    async ({ page }) => {
      await openHistory(page, fontPixels, width);
      await expectWholeCount(page);
      const line = await soldItems(page);
      expect(line.nameCut).toBe(true);
      expect(line.nameWidth).toBeGreaterThanOrEqual(
        NAME_FLOOR_REM * fontPixels
      );
      expect(Math.abs(line.othersTop - line.nameTop)).toBeLessThan(1);
      expect(line.othersLeft).toBeGreaterThanOrEqual(line.nameRight);
    }
  );
}
