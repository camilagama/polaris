/// <reference lib="dom" />
import { expect, test } from "@playwright/test";
import { WORKER_MARK } from "./worker-mark";

/**
 * Only a browser says where Tab goes from the field: the list is portaled to the end of the page.
 */
const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};
const SHIRT = {
  isDefaultVariant: true,
  listPrice: null,
  movingAverageCost: null,
  productId: "0199c2d0-0000-7000-8000-00000000b001",
  productName: "Camiseta Azul",
  productStatus: "active",
  quantity: 3,
  sku: "CAM-1",
  updatedAt: null,
  values: [],
  variantId: "0199c2d0-0000-7000-8000-00000000c001",
  version: 1,
};

const rpc = (json: unknown, status = 200) => ({
  body: JSON.stringify({ json, meta: [] }),
  contentType: "application/json",
  headers: { ...WORKER_MARK },
  status,
});

test("com a leitura dos produtos falha, Tab leva a Tentar novamente e a tecla relê a lista", async ({
  page,
}) => {
  const server: { failing: boolean; reads: number } = {
    failing: true,
    reads: 0,
  };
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
    switch (procedure) {
      case "organization/listMine":
        return route.fulfill(rpc({ organizations: [ORGANIZATION] }));
      case "category/list":
        return route.fulfill(rpc({ categories: [] }));
      case "product/list":
        return route.fulfill(rpc({ products: [] }));
      case "inventory/listBalances":
        server.reads += 1;
        // a refusal is not read again on its own, so the notice comes at once
        return route.fulfill(
          server.failing
            ? rpc(
                { code: "BAD_REQUEST", message: "Bad Request", status: 400 },
                400
              )
            : rpc({ entries: [SHIRT], more: false, nextCursor: null })
        );
      case "paymentProfile/list":
        return route.fulfill(rpc({ profiles: [] }));
      default:
        return route.abort("internetdisconnected");
    }
  });
  await page.goto("/sales");

  const search = page.getByLabel("Produto ou variante");
  const retry = page.getByRole("button", { name: "Tentar novamente" });
  const list = page.locator('[data-slot="combobox-content"]');
  await search.click();
  await expect(retry).toBeVisible();

  await search.press("Tab");
  await expect(retry).toBeFocused();
  await expect(list).toBeVisible();
  await page.keyboard.press("Shift+Tab");
  await expect(search).toBeFocused();
  await expect(retry).toBeVisible();

  await search.press("Tab");
  await expect(retry).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(list).toBeHidden();
  await expect(
    page.getByRole("button", { name: "Sobre Pagamento" })
  ).toBeFocused();

  await search.click();
  await search.press("Tab");
  await expect(retry).toBeFocused();
  const before = server.reads;
  await page.keyboard.press(" ");
  await expect.poll(() => server.reads).toBe(before + 1);
  await expect(retry).toBeVisible();
  await expect(search).toBeFocused();

  await search.press("Tab");
  await expect(retry).toBeFocused();
  server.failing = false;
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("option", { name: SHIRT.productName })
  ).toBeVisible();
  await expect(search).toBeFocused();
});
