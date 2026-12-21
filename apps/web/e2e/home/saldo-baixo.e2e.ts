/// <reference lib="dom" />

import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { WORKER_MARK } from "../worker-mark";
import { FakeServer, NOON, region, SOLD, serve, type Scenario } from "./shared";

/**
 * "N variantes com saldo baixo" in "Precisa de ação": the number is the one the Estoque lists under Baixo (balance
 * above zero and at most the limit, zero stays "Sem saldo"), and with the warning off the line does not exist.
 */
const LINK = "/inventory?filtro=saldo-baixo";
const WITHOUT_STOCK = /^2 variantes sem saldo/;
const LOW_STOCK = /^2 variantes com saldo baixo/;
const LOW_URL = /\/inventory\?filtro=saldo-baixo$/;

const rpc = (json: unknown) => ({
  body: JSON.stringify({ json, meta: [] }),
  contentType: "application/json",
  headers: { ...WORKER_MARK },
});

const entry = (n: number, quantity: number) => ({
  isDefaultVariant: true,
  listPrice: "50.00",
  movingAverageCost: "10.000000",
  productId: `0199c2d0-0000-7000-8000-0000000000f${n}`,
  productName: `Produto ${n}`,
  productStatus: "active",
  quantity,
  sku: null,
  updatedAt: null,
  values: [],
  variantId: `0199c2d0-0000-7000-8000-0000000000b${n}`,
  version: 1,
});

const ENTRIES = [
  entry(1, 0),
  entry(2, 0),
  entry(3, 1),
  entry(4, 3),
  entry(5, 4),
  entry(6, 12),
];

const SCENARIO: Scenario = {
  ...SOLD,
  soldWithoutCost: 0,
  stock: { all: 6, unknownCost: 0, withoutStock: 2, withStock: 4 },
};

async function openWith(page: Page, limit: number | null) {
  const server = new FakeServer(SCENARIO);
  server.now = NOON;
  await page.clock.install({ time: new Date(NOON) });
  await serve(page, server);
  await page.route("**/rpc/**", (route) => {
    const procedure = new URL(route.request().url()).pathname.replace(
      "/rpc/",
      ""
    );
    if (procedure === "stockSettings/get") {
      return route.fulfill(rpc({ lowStockThreshold: limit }));
    }
    if (procedure !== "inventory/listBalances") {
      return route.fallback();
    }
    const body = route.request().postData() ?? "";
    const low = body.includes('"stock":"low"');
    const without = body.includes('"stock":"without_stock"');
    return route.fulfill(
      rpc({
        entries: ENTRIES.filter((item) => {
          if (low) {
            return (
              limit !== null && item.quantity > 0 && item.quantity <= limit
            );
          }
          return without ? item.quantity === 0 : true;
        }),
        nextCursor: null,
      })
    );
  });
  await page.goto("/");
  await expect(
    page.getByRole("heading", { level: 1, name: "Início" })
  ).toBeVisible({ timeout: 20_000 });
}

test("com o aviso em 3 a linha diz o número da lista Baixo do Estoque, depois de 'sem saldo'", async ({
  page,
}) => {
  await openWith(page, 3);
  const attention = region(page, "Precisa de ação");
  const links = attention.getByRole("link");
  await expect(links).toHaveText([WITHOUT_STOCK, LOW_STOCK]);
  await expect(links.nth(1)).toHaveAttribute("href", LINK);

  await links.nth(1).click();
  await expect(page).toHaveURL(LOW_URL);
  const rows = page
    .getByRole("main")
    .getByRole("listitem")
    .filter({ hasText: "Produto " });
  await expect(rows).toHaveCount(2);
  await expect(rows.filter({ hasText: "Produto 3" })).toHaveCount(1);
  await expect(rows.filter({ hasText: "Produto 4" })).toHaveCount(1);
});

test("com o aviso desligado não há linha de saldo baixo", async ({ page }) => {
  await openWith(page, null);
  const attention = region(page, "Precisa de ação");
  await expect(attention).toContainText("2 variantes sem saldo");
  await expect(attention).not.toContainText("saldo baixo");
});
