/// <reference lib="dom" />

import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import {
  FakeServer,
  json,
  kpiGrid,
  NOON,
  openHome,
  periodCalls,
  readsEnded,
  region,
  SIZES,
  SOLD,
} from "./shared";

/** The store's day of the server's clock: noon in Brasília is the same date in UTC. */
const TODAY = new Date(NOON).toISOString().slice(0, 10);

/** What `SOLD` sold on that day. */
const TODAY_NET = "R$ 320,10";
const ARROW = "Ver as 2 vendas de hoje no Histórico";

const card = (page: Page) => region(page, "Vendas hoje");
const arrow = (page: Page) => page.getByRole("button", { name: ARROW });

async function answerEmptyHistory(page: Page): Promise<unknown[]> {
  const asked: unknown[] = [];
  await page.route("**/rpc/sale/list", (route) => {
    asked.push((route.request().postDataJSON() as { json: unknown }).json);
    return route.fulfill(json({ hasMore: false, sales: [] }));
  });
  return asked;
}

/**
 * What answers at a point of the card: the name of the control, or "desenho" on the sparkline, whose keyboard control
 * is deaf to the pointer and whose drawing reads it.
 */
const hits = (page: Page) =>
  card(page).evaluate((tile) => {
    const box = tile.getBoundingClientRect();
    const at = (x: number, y: number) => {
      const target = document.elementFromPoint(x, y);
      if (target?.closest("[data-kpi-spark]")) {
        return "desenho";
      }
      return target?.closest("button")?.getAttribute("aria-label") ?? null;
    };
    const middle = (selector: string) => {
      const rect = tile.querySelector(selector)?.getBoundingClientRect();
      return rect
        ? at(rect.x + rect.width / 2, rect.y + rect.height / 2)
        : null;
    };
    return {
      about: middle('[aria-label="Sobre Vendas hoje"]'),
      arrow: middle("[data-kpi-sales-link]"),
      bottomLeft: at(box.left + 6, box.bottom - 6),
      bottomRight: at(box.right - 6, box.bottom - 6),
      spark: middle("[data-kpi-spark]"),
    };
  });

test("o cartão inteiro abre o Histórico no dia de hoje, o rodapé repete o valor do cartão e voltar retorna ao Início", async ({
  page,
}) => {
  const server = new FakeServer(SOLD);
  await openHome(page, server);
  const listed = await answerEmptyHistory(page);
  await expect(card(page)).toContainText(TODAY_NET);
  await expect(arrow(page)).toBeVisible();
  await readsEnded(page);
  expect(
    periodCalls(server),
    "as duas leituras do Início, sem outra"
  ).toHaveLength(2);
  expect(listed, "o Início não lê vendas").toEqual([]);

  const box = await card(page).boundingBox();
  if (!box) {
    throw new Error("o cartão Vendas hoje não apareceu");
  }
  await page.mouse.click(box.x + 8, box.y + box.height - 8);

  await page.waitForURL("**/sales/history");
  await expect(
    page.getByRole("button", { name: "Sobre Vendas líquidas do período" })
  ).toBeVisible();
  await expect(page.getByText(TODAY_NET, { exact: true })).toBeVisible();
  expect(listed.at(-1)).toMatchObject({
    occurredFrom: TODAY,
    occurredTo: TODAY,
  });
  expect(listed.at(-1)).not.toHaveProperty("status");
  expect(periodCalls(server).at(-1)?.input).toMatchObject({
    from: TODAY,
    to: TODAY,
  });

  await page.goBack();
  await expect(
    page.getByRole("heading", { level: 1, name: "Início" })
  ).toBeVisible();
  await expect(arrow(page)).toBeVisible();
});

for (const size of [{ height: 800, width: 320 }, ...SIZES]) {
  test(`a seta não muda a altura dos cartões, e o (i) e o minigráfico respondem por cima dela (${size.width} px)`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    await openHome(page, new FakeServer(SOLD));
    await expect(card(page).locator("[data-kpi-spark] svg")).toBeVisible();
    await expect(arrow(page)).toBeVisible();
    expect(await hits(page)).toEqual({
      about: "Sobre Vendas hoje",
      arrow: ARROW,
      bottomLeft: ARROW,
      bottomRight: ARROW,
      spark: "desenho",
    });
    const heights = async () =>
      (await kpiGrid(page)).cells.map((cell) => Math.round(cell.height));
    const withArrow = await heights();
    // the mouse resting on the arrow itself keeps it: the drawing under it does not take the pointer
    await arrow(page).hover();
    await expect(arrow(page)).toBeVisible();
    await expect(card(page).locator("[data-kpi-date]")).toHaveCount(0);

    const slider = card(page).getByRole("slider");
    await slider.focus();
    await slider.press("ArrowLeft");
    await expect(page.locator("[data-kpi-sales-link]")).toHaveCount(0);
    expect(await heights()).toEqual(withArrow);
  });
}

test("o teclado alcança a seta entre o (i) e o minigráfico, e Enter abre o Histórico", async ({
  page,
}) => {
  await openHome(page, new FakeServer(SOLD));
  await answerEmptyHistory(page);
  await card(page).getByRole("button", { name: "Sobre Vendas hoje" }).focus();
  await page.keyboard.press("Tab");
  await expect(arrow(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await page.waitForURL("**/sales/history");
});

test("sem conexão a seta sai, e o foco que estava nela vai ao título", async ({
  page,
}) => {
  await openHome(page, new FakeServer(SOLD));
  await arrow(page).focus();
  await page.context().setOffline(true);
  await expect(page.locator("[data-kpi-sales-link]")).toHaveCount(0);
  await expect(
    page.getByRole("heading", { level: 1, name: "Início" })
  ).toBeFocused();
});
