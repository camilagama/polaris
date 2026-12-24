/// <reference lib="dom" />
import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import {
  assertNoPageScroll,
  assertNothingClipped,
  expectReflowFont,
  openReflowViewport,
  reflowTest,
  skipOutsideChromium,
} from "./reflow";
import { serveHealth, serveLabWorker, WORKER_MARK } from "./worker-mark";

/**
 * The list price in the row of a product: read from the server and from the copy of this device, hidden by "Esconder
 * valores" also in what the row says to a screen reader, changed by a price saved in the dialog without a reload, and
 * whole at 320 px with the browser font at 20 px.
 */
const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};
const NOW = new Date("2026-10-14T12:00:00-03:00");
const STAMP = NOW.toISOString();
const id = (n: number) => `0199c2d0-0000-7000-8000-0000000000${n}`;
const rpc = (json: unknown) => ({
  body: JSON.stringify({ json, meta: [] }),
  contentType: "application/json",
  headers: { ...WORKER_MARK },
});
const priced = (...prices: (string | null)[]) =>
  prices.map((listPrice) => ({ listPrice, sku: null, values: [] }));
const product = (n: number, name: string, extra: object = {}) => ({
  archivedAt: null,
  categoryId: null,
  createdAt: STAMP,
  deletedAt: null,
  description: null,
  id: id(20 + n),
  name,
  organizationId: ORGANIZATION.id,
  status: "active",
  updatedAt: STAMP,
  version: 1,
  ...extra,
});
const configuration = (listPrice: string | null) => ({
  configured: false,
  options: [],
  productVersion: 1,
  variants: [
    {
      id: id(31),
      isDefault: true,
      listPrice,
      position: null,
      sku: null,
      values: [],
    },
  ],
});

const rowOf = (page: Page, name: string) =>
  page.getByRole("button", { exact: true, name: `Editar ${name}` });
const DIGITS = /\d/;
const ASKS_VARIANTS = /"withVariants":true/;

/** The real route, without the offline runtime: the list comes from the server, as `products()` has it now. */
async function openServerList(page: Page, products: () => unknown[]) {
  const asked: string[] = [];
  const called: string[] = [];
  let price: string | null = null;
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
    const body = route.request().postData() ?? "";
    called.push(procedure);
    switch (procedure) {
      case "organization/listMine":
        return route.fulfill(rpc({ organizations: [ORGANIZATION] }));
      case "category/list":
        return route.fulfill(rpc({ categories: [] }));
      case "product/list":
        asked.push(body);
        return route.fulfill(rpc({ products: products() }));
      case "product/getVariants":
        return route.fulfill(rpc(configuration(price)));
      case "product/setVariantListPrice":
        price = "59.90";
        return route.fulfill(
          rpc({
            changed: true,
            configuration: configuration(price),
            product: product(1, "Camiseta"),
          })
        );
      default:
        return route.abort("internetdisconnected");
    }
  });
  await page.goto("/products");
  await expect(rowOf(page, "Camiseta")).toBeVisible();
  return { asked, called, savedPrice: () => price };
}

/** The lab of the offline screens: the list comes from the copy of this device. */
async function openDeviceList(page: Page) {
  await serveLabWorker(page);
  await page.goto("/offline-screens-lab?screen=products&catalog=seeded");
  await page.getByLabel("Usuário").fill(`user-${crypto.randomUUID()}`);
  await page.getByRole("button", { exact: true, name: "Iniciar" }).click();
  await expect(rowOf(page, "Calça jeans")).toBeVisible({ timeout: 20_000 });
}

test("com conexão, cada linha abre com o preço de tabela, numa leitura só da lista", async ({
  page,
}) => {
  const { asked, called } = await openServerList(page, () => [
    product(1, "Camiseta", { variants: priced("49.90", "49.90") }),
    product(2, "Calça", {
      description: "Corte reto",
      variants: priced("79.90", null, "49.90"),
    }),
    product(3, "Boné", { variants: priced(null) }),
    product(4, "Meia"),
  ]);
  await expect(rowOf(page, "Camiseta")).toHaveAccessibleDescription(
    "R$ 49,90 · Sem categoria"
  );
  await expect(rowOf(page, "Calça")).toHaveAccessibleDescription(
    "R$ 49,90 a R$ 79,90 · Sem categoria · Corte reto"
  );
  await expect(rowOf(page, "Boné")).toHaveAccessibleDescription(
    "Sem preço · Sem categoria"
  );
  await expect(rowOf(page, "Meia")).toHaveAccessibleDescription(
    "Sem categoria"
  );
  expect(asked).toHaveLength(1);
  expect(called).not.toContain("product/getVariants");
  expect(asked[0]).toMatch(ASKS_VARIANTS);
});

test("sem conexão, o preço sai da cópia do aparelho, em Ativos e em Arquivados", async ({
  context,
  page,
}) => {
  await openDeviceList(page);
  await context.setOffline(true);
  const row = (name: string) =>
    rowOf(page, name).locator("[id^=product-support-]");
  await expect(row("Camiseta do teste")).toHaveText(
    "R$ 49,90 a R$ 79,90 · Roupas · Algodão, corte reto."
  );
  await expect(row("Calça jeans")).toHaveText("R$ 159,90 · Roupas");
  await expect(row("Meia esportiva (par)")).toHaveText(
    "Sem preço · Sem categoria"
  );
  await expect(row("Boné aba reta")).toHaveText("Acessórios");
  await page.getByRole("tab", { name: "Arquivados" }).click();
  await expect(row("Jaqueta de inverno")).toHaveText("R$ 329,90 · Roupas");
});

test("'Esconder valores' esconde o preço da linha, também no que o leitor de tela ouve", async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.localStorage.setItem("polaris-valores", "escondidos");
  });
  await openServerList(page, () => [
    product(1, "Camiseta", { variants: priced("49.90", "79.90") }),
  ]);
  const row = rowOf(page, "Camiseta");
  await expect(row).toHaveAccessibleDescription(
    "valor escondido a valor escondido · Sem categoria"
  );
  await expect(row.locator("[data-masked-money]")).toHaveText([
    "R$ ••••",
    "R$ ••••",
  ]);
  await expect(row).not.toContainText(DIGITS);
});

test("salvar o preço na aba Variantes atualiza a linha sem recarregar a página", async ({
  page,
}) => {
  let savedPrice = (): string | null => null;
  const opened = await openServerList(page, () => [
    product(1, "Camiseta", { variants: priced(savedPrice()) }),
  ]);
  ({ savedPrice } = opened);
  const row = rowOf(page, "Camiseta");
  await expect(row).toHaveAccessibleDescription("Sem preço · Sem categoria");
  await page.evaluate(() => {
    document.body.dataset.mesmaPagina = "";
  });
  await page.getByRole("button", { name: "Mais ações para Camiseta" }).click();
  await page.getByRole("menuitem", { name: "Variantes" }).click();
  const section = page.getByRole("region", {
    name: "Preço de tabela das variantes",
  });
  await section.getByRole("textbox").fill("59,90");
  await section.getByRole("button", { name: "Salvar preço" }).click();
  await expect(section.getByRole("status")).toHaveText("Preço salvo.");
  await page.keyboard.press("Escape");
  await expect(row).toHaveAccessibleDescription("R$ 59,90 · Sem categoria");
  await expect(page.locator("body[data-mesma-pagina]")).toHaveCount(1);
});

test.describe("a 320 px com letra de 20 px", () => {
  skipOutsideChromium();

  reflowTest(
    "o preço de cada linha aparece inteiro, sem rolagem lateral",
    async ({ page }) => {
      await openReflowViewport(page);
      await openServerList(page, () => [
        product(1, "Camiseta", {
          description: "Algodão egípcio, corte reto, gola careca",
          variants: priced("49.90", "79.90"),
        }),
        product(2, "Relógio", { variants: priced("1249.90", "1479.90") }),
        product(3, "Lote fechado", {
          variants: priced("1234567.89", "9999999.99"),
        }),
        product(4, "Boné", { variants: priced(null) }),
      ]);
      await expectReflowFont(page);
      const main = page.locator("main");
      await assertNothingClipped(main, { allowScroll: ['[role="tablist"]'] });
      await assertNoPageScroll(page);
      const amounts = main.locator("[id^=product-support-] .tabular-nums");
      await expect(amounts).toHaveCount(6);
      const outside = await amounts.evaluateAll((elements) =>
        elements.flatMap((element) => {
          const amount = element.getBoundingClientRect();
          const row = element.closest("button")?.getBoundingClientRect();
          return row &&
            amount.height <
              2 * Number.parseFloat(getComputedStyle(element).fontSize) &&
            amount.left >= row.left - 0.5 &&
            amount.right <= row.right + 0.5 &&
            amount.bottom <= row.bottom + 0.5
            ? []
            : [element.textContent];
        })
      );
      expect(outside).toEqual([]);
    }
  );
});
