/// <reference lib="dom" />
import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { serveHealth, WORKER_MARK } from "./worker-mark";

/** The link of the success must keep the document, so the sale comes back with what was typed. */
const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};
const NOW = new Date("2026-11-20T15:00:00.000Z");
const variant = (suffix: string, productName: string, quantity: number) => ({
  isDefaultVariant: true,
  listPrice: null,
  movingAverageCost: "10.000000",
  productId: `0199c2d0-0000-7000-8000-00000000b${suffix}`,
  productName,
  productStatus: "active",
  quantity,
  sku: null,
  updatedAt: null,
  values: [],
  variantId: `0199c2d0-0000-7000-8000-00000000c${suffix}`,
  version: 1,
});
const SHORT_WARNING = /Acima do saldo/;
const COST_LABEL = /^Custo de cada unidade/;
const SALE_URL = /\/sales$/;

const rpc = (json: unknown) => ({
  body: JSON.stringify({ json, meta: [] }),
  contentType: "application/json",
  headers: { ...WORKER_MARK },
});

async function install(page: Page) {
  const shirt = variant("001", "Camiseta Azul", 1);
  // one product with a registered price (the form fills it) and one without (the person types it)
  const mug = { ...variant("002", "Caneca", 10), listPrice: "22.00" };
  const stock = [shirt, mug];
  await page.clock.setFixedTime(NOW);
  await serveHealth(page);
  await page.route("**/api/auth/get-session", (route) =>
    route.fulfill({
      body: JSON.stringify({ session: { id: "s" }, user: { id: "u" } }),
      contentType: "application/json",
      headers: { ...WORKER_MARK },
    })
  );
  await page.route("**/rpc/**", (route) => {
    const procedure = new URL(route.request().url()).pathname.replace(
      "/rpc/",
      ""
    );
    const input = (route.request().postDataJSON()?.json ?? {}) as {
      quantity?: number;
      variantId?: string;
      variantIds?: string[];
    };
    switch (procedure) {
      case "organization/listMine":
        return route.fulfill(rpc({ organizations: [ORGANIZATION] }));
      case "inventory/listBalances":
        return route.fulfill(
          rpc({
            entries: stock.filter(
              (entry) => input.variantIds?.includes(entry.variantId) ?? true
            ),
            more: false,
            nextCursor: null,
          })
        );
      case "inventory/receiveStock": {
        shirt.quantity += input.quantity ?? 0;
        shirt.version += 1;
        return route.fulfill(
          rpc({
            balance: {
              movingAverageCost: shirt.movingAverageCost,
              quantity: shirt.quantity,
              variantId: shirt.variantId,
              version: shirt.version,
            },
            movement: { createdAt: NOW.toISOString() },
            replayed: false,
          })
        );
      }
      case "paymentProfile/list":
        return route.fulfill(rpc({ profiles: [] }));
      case "stockSettings/get":
        return route.fulfill(rpc({ lowStockThreshold: null }));
      default:
        return route.abort("internetdisconnected");
    }
  });
}

const item = (page: Page, n: number) =>
  page.getByRole("group", { exact: true, name: `Item ${n}` });

async function choose(page: Page, n: number, name: string) {
  await item(page, n).getByLabel("Produto ou variante").click();
  await page.getByRole("option", { name }).click();
}

test("da venda com falta à entrada e de volta, com o que foi digitado e sem o aviso de falta", async ({
  page,
}) => {
  await install(page);
  await page.goto("/sales");

  await choose(page, 1, "Camiseta Azul");
  await item(page, 1).getByLabel("Quantidade").fill("3");
  await item(page, 1).getByLabel("Preço cobrado").fill("45,50");
  await item(page, 1).getByLabel("Preço de tabela").fill("50,00");
  await page.getByRole("button", { name: "Adicionar item" }).click();
  await choose(page, 2, "Caneca");
  await item(page, 2).getByLabel("Quantidade").fill("2");
  await item(page, 2).getByLabel("Preço cobrado").fill("19,90");
  await expect(item(page, 2).getByLabel("Preço de tabela")).toHaveValue(
    "22,00"
  );
  await expect(item(page, 1).getByText(SHORT_WARNING)).toBeVisible();

  await item(page, 1)
    .getByRole("link", { name: "Dar entrada no estoque" })
    .click();
  const panel = page.getByRole("region", { name: "Receber estoque" });
  await expect(panel.getByLabel("Quantidade recebida")).toHaveValue("2");
  await panel.getByLabel(COST_LABEL).fill("12,50");
  await panel.getByRole("button", { exact: true, name: "Revisar" }).click();
  await panel.getByRole("button", { name: "Confirmar recebimento" }).click();

  const status = panel.getByRole("status");
  await expect(status).toBeFocused();
  const back = panel.getByRole("link", { name: "Voltar para a venda" });
  await expect(back).toHaveAttribute("href", "/sales");
  await expect(panel.getByRole("button", { name: "Fechar" })).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(back).toBeFocused();

  // a mark on the window survives only while the document is the same
  await page.evaluate(() => {
    Object.assign(window, { sameDocument: true });
  });
  await page.keyboard.press("Enter");

  await expect(page).toHaveURL(SALE_URL);
  expect(await page.evaluate(() => "sameDocument" in window)).toBe(true);
  // the new balance on screen says the variants were read again: what follows is what that read left
  await expect(item(page, 1).getByText("Saldo 3")).toBeVisible();
  await expect(page.getByText(SHORT_WARNING)).toHaveCount(0);
  await expect(item(page, 1).getByLabel("Quantidade")).toHaveValue("3");
  await expect(item(page, 1).getByLabel("Preço cobrado")).toHaveValue("45,50");
  await expect(item(page, 1).getByLabel("Preço de tabela")).toHaveValue(
    "50,00"
  );
  await expect(item(page, 2).getByLabel("Quantidade")).toHaveValue("2");
  await expect(item(page, 2).getByLabel("Preço cobrado")).toHaveValue("19,90");
  await expect(item(page, 2).getByLabel("Preço de tabela")).toHaveValue(
    "22,00"
  );
  await expect(
    item(page, 1).getByText("Camiseta Azul", { exact: true })
  ).toBeVisible();
  await expect(
    item(page, 2).getByText("Caneca", { exact: true })
  ).toBeVisible();
});
