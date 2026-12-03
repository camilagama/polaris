import type { Route } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { EMAIL, serve } from "./shell-server";
import { WORKER_MARK } from "./worker-mark";

const STORE_MENU = /^Loja, conta e ajuda: /;

const failListMine = (route: Route) =>
  route.fulfill({
    body: JSON.stringify({
      json: { code: "INTERNAL_SERVER_ERROR", defined: false, status: 500 },
      meta: [],
    }),
    contentType: "application/json",
    headers: { ...WORKER_MARK },
    status: 500,
  });

for (const width of [360, 1280]) {
  test(`${width} px: com a lista de lojas sem abrir, a casca não diz o contrário do painel`, async ({
    page,
  }) => {
    await page.setViewportSize({ height: 800, width });
    await serve(page);
    await page.route("**/rpc/organization/listMine", failListMine);
    await page.goto("/products");
    const title = page.getByRole("heading", { name: "O Polaris não abriu" });
    await expect(title).toBeVisible();

    await expect(page.locator(".sync-status")).toHaveCount(0);
    await expect(page.locator("[aria-current]")).toHaveCount(0);

    const menu = page.getByRole("button", { name: STORE_MENU });
    await expect(page.locator("[data-app-header]")).not.toContainText(EMAIL);
    await menu.click();
    await expect(page.locator("[data-store-identity]")).toContainText(EMAIL);

    const action = page.getByRole("button", { name: "Tentar novamente" });
    const box = await action.boundingBox();
    const panel = await page.locator("section[aria-labelledby]").boundingBox();
    if (width < 760) {
      expect(box?.height).toBeGreaterThanOrEqual(44);
      expect(box?.width).toBeGreaterThan((panel?.width ?? 0) - 40);
    } else {
      expect(box?.width).toBeLessThan((panel?.width ?? 0) / 2);
    }
  });
}

const LONG_ADDRESS = `/${"endereco-muito-longo-que-nao-existe-".repeat(6)}fim`;

test("360 px: o 404 de um endereço longo corta o endereço em uma linha e a ação principal tem 44 px e a largura do painel", async ({
  page,
}) => {
  await page.setViewportSize({ height: 800, width: 360 });
  await serve(page);
  await page.goto(LONG_ADDRESS);
  await expect(
    page.getByRole("heading", { name: "Página não encontrada" })
  ).toBeVisible();

  const address = page.locator("code", { hasText: LONG_ADDRESS });
  await expect(address).toBeVisible();
  const line = await address.locator("xpath=..").boundingBox();
  expect(line?.height).toBeLessThan(30);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth
    )
  ).toBe(true);

  const box = await page
    .getByRole("link", { exact: true, name: "Ir para o Início" })
    .boundingBox();
  const panel = await page
    .locator("section[aria-labelledby=app-not-found-title]")
    .boundingBox();
  expect(panel).not.toBeNull();
  expect(box?.height).toBeGreaterThanOrEqual(44);
  expect(box?.width).toBeGreaterThan((panel?.width ?? 0) - 40);
});
