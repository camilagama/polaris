/// <reference lib="dom" />
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { serveHealth, serveLabWorker, WORKER_MARK } from "./worker-mark";

/**
 * A filled number field selects its content when it receives the focus (ui/input-group.tsx), so that what the person
 * types replaces it. Here the browser places the caret for real: the finger at 360 px on the quantity and the price
 * of the sale, the received quantity, the limit of Estoque baixo and the price of a saved product; the second tap, and
 * the mouse dragging over a part of the text.
 */
const NOW = new Date("2026-10-14T12:00:00-03:00");
const STAMP = NOW.toISOString();
const SHIRT_OPTION = /Camiseta do laboratório · Azul/;
const TOTAL_45 = /R\$\s45,00/;
const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};
const id = (n: number) => `0199c2d0-0000-7000-8000-0000000000${n}`;

const rpc = (json: unknown) => ({
  body: JSON.stringify({ json, meta: [] }),
  contentType: "application/json",
  headers: { ...WORKER_MARK },
});

const selection = (field: Locator) =>
  field.evaluate((input: HTMLInputElement) => [
    input.selectionStart,
    input.selectionEnd,
  ]);

/** The finger on the field, then the keyboard: what the person does to change a number. */
async function tapAndType(page: Page, field: Locator, typed: string) {
  await field.tap();
  await expect(field).toBeFocused();
  await page.keyboard.type(typed);
  await expect(field).toHaveValue(typed);
}

async function startLab(page: Page, screen: "sale" | "stock", title: string) {
  await serveLabWorker(page);
  await page.clock.setFixedTime(NOW);
  await page.goto(`/offline-screens-lab?screen=${screen}`);
  await page.getByLabel("Usuário").fill(`user-${crypto.randomUUID()}`);
  await page.getByRole("button", { exact: true, name: "Iniciar" }).click();
  await expect(page.getByTestId("message")).toContainText(
    "Iniciar: ok (ready)",
    { timeout: 20_000 }
  );
  await expect(
    page.getByRole("heading", { exact: true, name: title })
  ).toBeVisible();
}

async function openSaleItem(page: Page) {
  await page.route("**/rpc/paymentProfile/list", (route) =>
    route.fulfill(rpc({ profiles: [] }))
  );
  await startLab(page, "sale", "Nova venda");
  // the variants come from this device's collections, which the lab fills
  await page.getByLabel("Rede disponível").uncheck();
  const item = page.getByRole("group", { exact: true, name: "Item 1" });
  await item.getByLabel("Produto ou variante").fill("camiseta azul");
  await page.getByRole("option", { name: SHIRT_OPTION }).click();
  await page.getByLabel("Rede disponível").check();
  return item;
}

async function openStockEntry(page: Page) {
  await page.route("**/rpc/inventory/listBalances", (route) =>
    route.fulfill(
      rpc({
        entries: [
          {
            isDefaultVariant: false,
            listPrice: "50.00",
            // a balance without a cost would block the entry
            movingAverageCost: "12.000000",
            productId: id(91),
            productName: "Camiseta do teste",
            productStatus: "active",
            quantity: 5,
            sku: null,
            updatedAt: STAMP,
            values: [{ optionName: "cor", optionValueName: "Azul" }],
            variantId: id(92),
            version: 1,
          },
        ],
        nextCursor: null,
      })
    )
  );
  await startLab(page, "stock", "Estoque");
  await page
    .getByRole("button", { name: "Receber estoque de Camiseta do teste, Azul" })
    .click();
  return page.getByLabel("Quantidade recebida");
}

/** The real routes, with the session and the API answered here. */
async function openRoute(
  page: Page,
  path: string,
  answers: Record<string, unknown>
) {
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
    const all: Record<string, unknown> = {
      "organization/listMine": { organizations: [ORGANIZATION] },
      ...answers,
    };
    return procedure in all
      ? route.fulfill(rpc(all[procedure]))
      : route.abort("internetdisconnected");
  });
  await page.goto(path);
}

async function openStockLimit(page: Page) {
  await openRoute(page, "/configuracoes?aba=estoque", {
    "stockSettings/get": { lowStockThreshold: 3 },
  });
  return page.getByLabel("Avisar quando restarem até");
}

async function openSavedPrice(page: Page) {
  await openRoute(page, "/products", {
    "category/list": { categories: [] },
    "product/getVariants": {
      configured: false,
      optionValues: [],
      productId: id(21),
      productVersion: 1,
      variants: [
        {
          id: id(31),
          isDefault: true,
          listPrice: "49.90",
          sku: null,
          values: [],
          version: 1,
        },
      ],
    },
    "product/list": {
      products: [
        {
          archivedAt: null,
          categoryId: null,
          createdAt: STAMP,
          deletedAt: null,
          description: null,
          id: id(21),
          name: "Camiseta do teste",
          organizationId: ORGANIZATION.id,
          status: "active",
          updatedAt: STAMP,
          version: 1,
        },
      ],
    },
  });
  await page
    .getByRole("button", { name: "Mais ações para Camiseta do teste" })
    .click();
  await page.getByRole("menuitem", { name: "Variantes" }).click();
  return page.getByRole("textbox", {
    name: "Preço de tabela · Variante padrão",
  });
}

test.describe("com toque, a 360 px", () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: { height: 740, width: 360 },
  });

  test("AC-1: na Nova venda, tocar em Quantidade com 1 e digitar 2 deixa 2", async ({
    page,
  }) => {
    const item = await openSaleItem(page);
    const quantity = item.getByLabel("Quantidade", { exact: true });
    await expect(quantity).toHaveValue("1");
    await tapAndType(page, quantity, "2");
  });

  test("AC-2: tocar em Preço cobrado com 49,90 e digitar 45 deixa 45, e o total é de R$ 45,00", async ({
    page,
  }) => {
    const item = await openSaleItem(page);
    const price = item.getByLabel("Preço cobrado");
    await price.fill("49,90");
    await price.blur();
    await tapAndType(page, price, "45");
    await expect(
      page.getByRole("region", { exact: true, name: "Resumo" })
    ).toContainText(TOTAL_45);
  });

  test("AC-3: Quantidade recebida, na entrada de estoque, é trocada pelo que se digita", async ({
    page,
  }) => {
    const quantity = await openStockEntry(page);
    await expect(quantity).toHaveValue("1");
    // the stepper writes the number and leaves the caret after it
    await page.getByRole("button", { name: "Mais uma unidade" }).tap();
    await expect(quantity).toHaveValue("2");
    await tapAndType(page, quantity, "8");
  });

  test("AC-3: o limite de Estoque baixo salvo é trocado pelo que se digita", async ({
    page,
  }) => {
    const limit = await openStockLimit(page);
    await expect(limit).toHaveValue("3");
    await tapAndType(page, limit, "12");
  });

  test("AC-3: o preço de um produto já salvo é trocado pelo que se digita", async ({
    page,
  }) => {
    const price = await openSavedPrice(page);
    await expect(price).toHaveValue("49,90");
    await tapAndType(page, price, "45");
  });

  test("AC-5: o segundo toque põe o cursor, sem selecionar de novo", async ({
    page,
  }) => {
    const price = await openSavedPrice(page);
    await expect(price).toHaveValue("49,90");
    await price.tap();
    await expect.poll(() => selection(price)).toEqual([0, 5]);
    // at the far left of the field, before the first digit: a place the first tap, at the middle, did not touch
    await price.tap({ position: { x: 2, y: 8 } });
    await expect.poll(() => selection(price)).toEqual([0, 0]);
    // the "R$" beside the field: the focus stays, and so does the caret
    const box = await price.boundingBox();
    if (!box) {
      throw new Error("the price field has no box");
    }
    await page.touchscreen.tap(box.x - 12, box.y + box.height / 2);
    await expect(price).toBeFocused();
    await expect.poll(() => selection(price)).toEqual([0, 0]);
    await page.keyboard.type("1");
    await expect(price).toHaveValue("149,90");
  });

  test("AC-5: tocar e sair sem digitar mantém o valor", async ({ page }) => {
    const price = await openSavedPrice(page);
    await price.tap();
    await expect.poll(() => selection(price)).toEqual([0, 5]);
    await price.blur();
    await expect(price).toHaveValue("49,90");
  });
});

test.describe("com mouse", () => {
  test.use({
    hasTouch: false,
    isMobile: false,
    viewport: { height: 800, width: 1280 },
  });

  test("um clique seleciona tudo e o segundo põe o cursor", async ({
    page,
  }) => {
    const limit = await openStockLimit(page);
    await expect(limit).toHaveValue("3");
    await limit.click();
    await expect.poll(() => selection(limit)).toEqual([0, 1]);
    await limit.click({ position: { x: 2, y: 8 } });
    await expect.poll(() => selection(limit)).toEqual([0, 0]);
  });

  test("arrastar sobre um trecho no primeiro clique deixa só o trecho", async ({
    page,
  }) => {
    const price = await openSavedPrice(page);
    await expect(price).toHaveValue("49,90");
    const box = await price.boundingBox();
    if (!box) {
      throw new Error("the price field has no box");
    }
    // from inside the text to before its start: what is left of where the button went down
    const middle = box.y + box.height / 2;
    await page.mouse.move(box.x + 32, middle);
    await page.mouse.down();
    await page.mouse.move(box.x + 1, middle, { steps: 8 });
    await page.mouse.up();
    const [start, end] = await selection(price);
    expect(start).toBe(0);
    expect(end).toBeGreaterThan(0);
    expect(end).toBeLessThan(5);
  });

  test("arrastar sobre o número já selecionado escolhe um trecho, sem levar o texto", async ({
    page,
  }) => {
    const price = await openSavedPrice(page);
    await price.click();
    await expect.poll(() => selection(price)).toEqual([0, 5]);
    const box = await price.boundingBox();
    if (!box) {
      throw new Error("the price field has no box");
    }
    const middle = box.y + box.height / 2;
    await page.mouse.move(box.x + 32, middle);
    await page.mouse.down();
    await page.mouse.move(box.x + 1, middle, { steps: 8 });
    await page.mouse.up();
    const [start, end] = await selection(price);
    expect(start).toBe(0);
    expect(end).toBeGreaterThan(0);
    expect(end).toBeLessThan(5);
    await expect(price).toHaveValue("49,90");
  });
});
