/// <reference lib="dom" />
import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { serveHealth, WORKER_MARK } from "./worker-mark";

/**
 * Estoque without a connection at 760 px, where the title shares its line with "Atualizar" and "Dar entrada por
 * planilha": the reason under the button is as wide as the button, so it takes no room from the title.
 */
const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};
const NOW = new Date("2026-10-14T12:00:00-03:00");
const REASON = "Dar entrada por planilha precisa de conexão.";
const ENTRY = {
  isDefaultVariant: true,
  listPrice: "50.00",
  movingAverageCost: "62.400000",
  productId: "0199c2d0-0000-7000-8000-000000000110",
  productName: "Calça jeans",
  productStatus: "active",
  quantity: 3,
  sku: null,
  updatedAt: NOW.toISOString(),
  values: [],
  variantId: "0199c2d0-0000-7000-8000-000000000111",
  version: 1,
};

const rpc = (json: unknown) => ({
  body: JSON.stringify({ json, meta: [] }),
  contentType: "application/json",
  headers: { ...WORKER_MARK },
});

async function openStock(page: Page, width: number) {
  await page.setViewportSize({ height: 900, width });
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
    "inventory/listBalances": { entries: [ENTRY], nextCursor: null },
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
  await expect(
    page.getByRole("link", { name: "Dar entrada por planilha" })
  ).toBeVisible();
  await expect(page.getByText("Calça jeans")).toBeVisible();
}

function measure(page: Page) {
  return page.evaluate(() => {
    const title = document.querySelector("h1");
    const line = document.querySelector("[data-title-line]");
    const button = line?.querySelector("[data-title-actions] a");
    const reason = button?.nextElementSibling;
    if (!(title && button)) {
      throw new Error("the title line is not on the screen");
    }
    const box = (item: Element) => {
      const { bottom, height, left, right, top, width } =
        item.getBoundingClientRect();
      return { bottom, height, left, right, top, width };
    };
    const range = document.createRange();
    range.selectNodeContents(title);
    return {
      button: box(button),
      reason: reason
        ? {
            ...box(reason),
            clientWidth: reason.clientWidth,
            scrollWidth: reason.scrollWidth,
          }
        : null,
      titleLines: new Set(
        [...range.getClientRects()].map((rect) => Math.round(rect.top))
      ).size,
    };
  });
}

test("a 760 px sem conexão, 'Estoque' fica numa linha e a frase inteira sob o botão, na largura dele", async ({
  page,
}) => {
  await openStock(page, 760);
  await page.context().setOffline(true);
  await expect(page.getByText(REASON, { exact: true })).toBeVisible();

  const found = await measure(page);
  expect(found.titleLines, "o título não parte").toBe(1);
  const { button, reason } = found;
  expect(reason?.top ?? 0, "a frase sob o botão").toBeGreaterThanOrEqual(
    button.bottom
  );
  expect(reason?.left ?? 0).toBeCloseTo(button.left, 0);
  expect(reason?.width ?? 0).toBeCloseTo(button.width, 0);
  expect(reason?.scrollWidth ?? 1).toBeLessThanOrEqual(
    reason?.clientWidth ?? 0
  );
});

for (const width of [760, 1280]) {
  test(`a ${width} px a conexão que cai não muda o botão de lugar nem de tamanho`, async ({
    page,
  }) => {
    await openStock(page, width);
    const online = await measure(page);
    expect(online.titleLines).toBe(1);
    await page.context().setOffline(true);
    await expect(page.getByText(REASON, { exact: true })).toBeVisible();
    const offline = await measure(page);
    expect(offline.titleLines).toBe(1);
    expect(offline.button.left).toBeCloseTo(online.button.left, 0);
    expect(offline.button.width).toBeCloseTo(online.button.width, 0);
  });
}
