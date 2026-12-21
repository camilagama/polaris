/// <reference lib="dom" />
import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { serveHealth, WORKER_MARK } from "./worker-mark";

/**
 * The "Precisa de ação" strip of Estoque with the low balance warning, in the real route and the API answered by the
 * test: the link counts the same variants the Baixo list shows (a balance of zero is "sem saldo", never low), it sits
 * between "sem saldo" and "sem custo", and a tap applies the Baixo filter without leaving the screen. With the warning
 * off the strip asks the server nothing about low balances.
 */
const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};
const NOW = new Date("2026-10-30T15:00:00.000Z");

const rpc = (json: unknown, status = 200) => ({
  body: JSON.stringify({ json, meta: [] }),
  contentType: "application/json",
  headers: { ...WORKER_MARK },
  status,
});

const entry = (
  n: number,
  name: string,
  quantity: number,
  cost: string | null
) => ({
  isDefaultVariant: true,
  listPrice: "50.00",
  movingAverageCost: cost,
  productId: `0199c2d0-0000-7000-8000-0000000000f${n}`,
  productName: name,
  productStatus: "active",
  quantity,
  sku: null,
  updatedAt: NOW.toISOString(),
  values: [],
  variantId: `0199c2d0-0000-7000-8000-0000000000b${n}`,
  version: 1,
});

const ENTRIES = [
  entry(1, "Camiseta lisa", 1, "10.000000"),
  entry(2, "Calça jeans", 3, "10.000000"),
  entry(3, "Boné aba reta", 4, "10.000000"),
  entry(4, "Meia esportiva", 0, "10.000000"),
  entry(5, "Cinto de couro", 2, null),
];

interface Server {
  reads: string[];
}

async function serve(page: Page, limit: number | null): Promise<Server> {
  const server: Server = { reads: [] };
  await page.clock.setFixedTime(NOW);
  await page.route("**/api/auth/get-session", (route) =>
    route.fulfill({
      body: JSON.stringify({ session: { id: "s" }, user: { id: "u" } }),
      contentType: "application/json",
      headers: { ...WORKER_MARK },
    })
  );
  await serveHealth(page);
  await page.route("**/rpc/**", (route) => {
    const procedure = new URL(route.request().url()).pathname.replace(
      "/rpc/",
      ""
    );
    if (procedure === "organization/listMine") {
      return route.fulfill(
        rpc({ billingSelfService: true, organizations: [ORGANIZATION] })
      );
    }
    if (procedure === "stockSettings/get") {
      return route.fulfill(rpc({ lowStockThreshold: limit }));
    }
    if (procedure === "inventory/listBalances") {
      const body = route.request().postData() ?? "";
      server.reads.push(body);
      const only = (keep: (item: (typeof ENTRIES)[number]) => boolean) =>
        route.fulfill(rpc({ entries: ENTRIES.filter(keep), nextCursor: null }));
      if (body.includes('"stock":"low"')) {
        return only(
          (item) =>
            limit !== null && item.quantity > 0 && item.quantity <= limit
        );
      }
      if (body.includes('"stock":"without_stock"')) {
        return only((item) => item.quantity === 0);
      }
      if (body.includes('"cost":"unknown"')) {
        return only((item) => item.movingAverageCost === null);
      }
      return only(() => true);
    }
    return route.abort("internetdisconnected");
  });
  return server;
}

const STRIP_LINKS = /sem saldo|saldo baixo|sem custo/;
const INVENTORY_URL = /\/inventory$/;

const strip = (page: Page) => page.getByRole("link", { name: STRIP_LINKS });

const row = (page: Page, name: string) =>
  page.getByRole("listitem").filter({ hasText: name });

test("com o aviso em 4 a faixa diz '1 variante sem saldo · 4 com saldo baixo · 1 sem custo', nessa ordem", async ({
  page,
}) => {
  await serve(page, 4);
  await page.goto("/inventory");
  await expect(strip(page)).toHaveText([
    "1 variante sem saldo",
    "4 com saldo baixo",
    "1 sem custo",
  ]);
});

test("tocar no link aplica o filtro Baixo sem sair da tela, e o número é o da lista", async ({
  page,
}) => {
  await serve(page, 3);
  await page.goto("/inventory");
  const link = page.getByRole("link", { name: "3 com saldo baixo" });
  await expect(link).toHaveAttribute("href", "/inventory?filtro=saldo-baixo");
  await link.click();
  await expect(page).toHaveURL(INVENTORY_URL);
  await expect(page.getByText("3 variantes")).toBeVisible();
  await expect(row(page, "Camiseta lisa")).toBeVisible();
  await expect(row(page, "Calça jeans")).toBeVisible();
  await expect(row(page, "Cinto de couro")).toBeVisible();
  await expect(row(page, "Boné aba reta")).toHaveCount(0);
  await expect(row(page, "Meia esportiva")).toHaveCount(0);
});

test("com o aviso desligado a faixa é a de hoje e não pergunta nada sobre saldo baixo", async ({
  page,
}) => {
  const server = await serve(page, null);
  await page.goto("/inventory");
  await expect(strip(page)).toHaveText(["1 variante sem saldo", "1 sem custo"]);
  expect(server.reads.some((body) => body.includes('"stock":"low"'))).toBe(
    false
  );
});
