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
import { WORKER_MARK } from "./worker-mark";

/**
 * The two sentences about variants and stock at 320 px with the browser font at 20 px, with the API answered by the
 * test: the hint of the quantity in the new product and the refusal of the configuration.
 */
skipOutsideChromium();

const HINT =
  "Deixe vazio se ainda não tem estoque ou se vai criar variantes (tamanho, cor).";
const REFUSAL =
  "Este produto já teve estoque, por isso não aceita variantes. Cadastre outro sem preencher “Quantos você tem agora” e crie as variantes nele. Depois zere o estoque deste e arquive.";

const NOW = new Date("2026-10-14T12:00:00-03:00");
const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};
const PRODUCT = {
  archivedAt: null,
  categoryId: null,
  createdAt: NOW.toISOString(),
  deletedAt: null,
  description: null,
  id: "0199c2d0-0000-7000-8000-000000000021",
  name: "Camiseta do teste",
  organizationId: ORGANIZATION.id,
  status: "active",
  updatedAt: NOW.toISOString(),
  version: 1,
};
const CONFIGURATION = {
  configured: false,
  optionValues: [],
  productId: PRODUCT.id,
  productVersion: 1,
  variants: [
    {
      id: "0199c2d0-0000-7000-8000-000000000031",
      isDefault: true,
      listPrice: null,
      sku: null,
      values: [],
      version: 1,
    },
  ],
};

const rpc = (json: unknown, status = 200) => ({
  body: JSON.stringify({ json, meta: [] }),
  contentType: "application/json",
  headers: { ...WORKER_MARK },
  status,
});

const stockHistoryRefused = rpc(
  {
    code: "CONFLICT",
    data: { reason: "product_default_variant_stock_history_conflict" },
    defined: false,
    message: "Conflict",
    status: 409,
  },
  409
);

/** Opens `path` in the server mode and counts the reads of the variants. */
async function openProducts(page: Page, path: string) {
  const reads = { variants: 0 };
  await openReflowViewport(page);
  await page.clock.setFixedTime(NOW);
  await page.route("**/api/auth/get-session", (route) =>
    route.fulfill({
      body: JSON.stringify({ session: { id: "s" }, user: { id: "u" } }),
      contentType: "application/json",
      headers: { ...WORKER_MARK },
    })
  );
  const answers: Record<string, (route: Route) => Promise<void>> = {
    "category/list": (route) => route.fulfill(rpc({ categories: [] })),
    "organization/listMine": (route) =>
      route.fulfill(rpc({ organizations: [ORGANIZATION] })),
    "product/configureVariants": (route) => route.fulfill(stockHistoryRefused),
    "product/getVariants": (route) => {
      reads.variants += 1;
      return route.fulfill(rpc(CONFIGURATION));
    },
    "product/list": (route) => route.fulfill(rpc({ products: [PRODUCT] })),
  };
  await page.route("**/rpc/**", (route) => {
    const procedure = new URL(route.request().url()).pathname.replace(
      "/rpc/",
      ""
    );
    const answer = answers[procedure];
    return answer ? answer(route) : route.abort("internetdisconnected");
  });
  await page.goto(path);
  await expectReflowFont(page);
  return reads;
}

reflowTest(
  "a dica de 'Quantos você tem agora' quebra sem cortar nem rolar de lado",
  async ({ page }) => {
    await openProducts(page, "/products?novo=1");
    const dialog = page.getByRole("dialog", { name: "Novo produto" });
    await expect(dialog.getByText(HINT)).toBeVisible();

    await assertNothingClipped(dialog);
    await assertNoPageScroll(page);
  }
);

reflowTest(
  "a recusa por estoque é um alerta, quebra sem cortar e o digitado fica",
  async ({ page }) => {
    const reads = await openProducts(page, "/products");
    await page
      .getByRole("button", { name: `Mais ações para ${PRODUCT.name}` })
      .click();
    await page.getByRole("menuitem", { name: "Variantes" }).click();
    await page.getByRole("checkbox", { name: "Cor" }).click();
    const values = page.getByLabel("Valores de Cor");
    await values.fill("Azul\nPreta");
    await page.getByRole("button", { name: "Adicionar combinação" }).click();
    await page.getByRole("combobox", { exact: true, name: "Cor" }).click();
    await page.getByRole("option", { exact: true, name: "Azul" }).click();
    await page.getByRole("listbox").waitFor({ state: "detached" });
    await page.getByRole("button", { name: "Salvar variantes" }).click();

    const dialog = page.getByRole("dialog", { name: PRODUCT.name });
    const alert = dialog.getByRole("alert");
    await expect(alert).toHaveText(REFUSAL);
    await expect(alert).toBeFocused();
    await expect(values).toHaveValue("Azul\nPreta");
    expect(reads.variants).toBe(1);

    await assertNothingClipped(dialog, { allowScroll: ['[role="tablist"]'] });
    await assertNoPageScroll(page);
  }
);
