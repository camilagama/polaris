/// <reference lib="dom" />
// Only types from Playwright: `ui-screens.ts` is read under Vitest by the source rules.
import type { Page, Route } from "@playwright/test";
import { mediaListBody, solidPng } from "../e2e/media-fixtures";
import { chooseImageAction, imageMenu } from "../e2e/image-actions";
import { showScreenAlone } from "./show-screen-alone";
import { serveLabWorker, WORKER_MARK } from "./worker-mark";

/**
 * The states of the products screen the interface guardrails measure: the screen in the lab of the screens
 * (`/offline-screens-lab?screen=products`) over the real offline runtime, with the catalog the lab seeds
 * (`&catalog=seeded`: five active products, one archived, two categories), and the variants answered by the test
 * (`page.route`). Only a few states: each one starts the runtime of the lab (OPFS and SQLite) in every context of the
 * map, which costs more than a static page, and the CI job has a limit of 30 minutes; the other states (the
 * archived list, the search with no match, the variants already configured, no connection) are proved in `e2e/products-screen.e2e.ts`
 * and in the captures of the pull request. Synthetic data only. The lab's own controls are hidden at the end of each state, so what
 * is measured is the screen alone. The states that need the server mode (loading, the list failing to load) are in
 * `e2e/products-screen.e2e.ts`: the lab always has the device's collections.
 */
const id = (n: number) => `0199c2d0-0000-7000-8000-0000000000${n}`;
const PRODUCT_ID = id(21);
const NOW = new Date("2026-10-15T12:00:00.000Z");
const DAY = 86_400_000;
const LONG_NAME =
  "Cinto de couro legítimo com fivela dourada, tamanho único ajustável";

const rpc = (body: unknown) => ({
  body: JSON.stringify({ json: body, meta: [] }),
  contentType: "application/json",
  headers: { ...WORKER_MARK },
});

const DEFAULT_CONFIGURATION = {
  configured: false,
  optionValues: [],
  productId: PRODUCT_ID,
  productVersion: 1,
  variants: [
    {
      id: id(31),
      isDefault: true,
      listPrice: "50.00",
      sku: "CAM-001",
      values: [],
      version: 1,
    },
  ],
};

const serveVariants = (page: Page, configuration: unknown) =>
  page.route("**/rpc/product/getVariants", (route: Route) =>
    route.fulfill(rpc(configuration))
  );

const menuOf = (page: Page, name: string) =>
  page.getByRole("button", { name: `Mais ações para ${name}` });

/** Starts the lab's runtime and waits for the screen. */
async function openProductsLab(page: Page) {
  await serveVariants(page, DEFAULT_CONFIGURATION);
  await serveLabWorker(page);
  await page.goto("/offline-screens-lab?screen=products&catalog=seeded");
  await page.getByLabel("Usuário").fill(`guardrails-${crypto.randomUUID()}`);
  await page.getByRole("button", { exact: true, name: "Iniciar" }).click();
  await page
    .getByTestId("message")
    .filter({ hasText: "Iniciar: ok (ready)" })
    .waitFor({ timeout: 20_000 });
  await page.getByRole("heading", { exact: true, name: "Produtos" }).waitFor();
  await page.getByText("Calça jeans").waitFor();
}

async function openVariants(page: Page, name = "Camiseta do teste") {
  await menuOf(page, name).click();
  await page.getByRole("menuitem", { name: "Variantes" }).click();
  await page
    .getByRole("heading", { level: 3, name: "SKU das variantes" })
    .waitFor();
}

const CONFIGURED_VARIANTS = {
  configured: true,
  options: [],
  productId: PRODUCT_ID,
  productVersion: 2,
  variants: [
    ...DEFAULT_CONFIGURATION.variants,
    ...[1, 2].map((n) => ({
      id: id(60 + n),
      isDefault: false,
      listPrice: "50.00",
      sku: `CAM-00${n}`,
      values: [
        {
          optionName: "color",
          optionValueId: id(40 + n),
          optionValueName: n === 1 ? "Azul" : "Preta",
        },
      ],
      version: 1,
    })),
  ],
};

/** The images panel of "Camiseta do teste": two images answered by the test, and the variants it can be tied to. */
async function openMediaPanel(page: Page) {
  await openProductsLab(page);
  await serveVariants(page, CONFIGURED_VARIANTS);
  await page.route("**/api/products/*/media**", (route: Route) =>
    route.request().method() === "GET"
      ? route.fulfill({
          body: mediaListBody(2),
          contentType: "application/json",
          headers: { ...WORKER_MARK },
        })
      : route.abort("failed")
  );
  await page.route("**/api/media/**", (route: Route) =>
    route.fulfill({
      body: solidPng(96, 96, [150, 160, 170]),
      contentType: "image/png",
    })
  );
  await menuOf(page, "Camiseta do teste").click();
  await page.getByRole("menuitem", { name: "Imagens" }).click();
  await page
    .getByRole("heading", { level: 3, name: "Imagens associadas" })
    .waitFor();
  await imageMenu(page, 2).waitFor();
}

/** A spreadsheet of the import (corte 2.5) as the file the person chooses: nothing of it goes to the server. */
const importFile = (lines: readonly string[]) => ({
  buffer: Buffer.from(`${lines.join("\r\n")}\r\n`, "utf8"),
  mimeType: "text/csv",
  name: "produtos.csv",
});

/** Opens "Importar planilha", chooses the file and reads it: the preview, with the store's names answered here. */
async function openImportPreview(page: Page, lines: readonly string[]) {
  await openProductsLab(page);
  await page.route("**/rpc/product/namesExisting", (route: Route) =>
    route.fulfill(rpc({ names: ["Calça jeans"] }))
  );
  // the plan is not read here: the preview goes without the notice of the plan's room
  await page.route("**/rpc/billing/readPlan", (route: Route) =>
    route.abort("failed")
  );
  await page.getByRole("button", { name: "Importar planilha" }).click();
  const dialog = page.getByRole("dialog", { name: "Importar planilha" });
  await dialog.locator('input[type="file"]').setInputFiles(importFile(lines));
  await dialog.getByRole("button", { name: "Ver a prévia" }).click();
  await dialog.getByText("Passo 2 de 4 · Prévia").waitFor();
  return dialog;
}

export const productStates = {
  /** The lab's catalog with no product: the empty sentence of the list. */
  async empty(page: Page) {
    await serveLabWorker(page);
    await page.goto("/offline-screens-lab?screen=products");
    await page.getByLabel("Usuário").fill(`guardrails-${crypto.randomUUID()}`);
    await page.getByRole("button", { exact: true, name: "Iniciar" }).click();
    await page
      .getByTestId("message")
      .filter({ hasText: "Iniciar: ok (ready)" })
      .waitFor({ timeout: 20_000 });
    await page
      .getByRole("heading", { exact: true, name: "Produtos" })
      .waitFor();
    await page.getByText("Nenhum produto ainda.").waitFor();
    await showScreenAlone(page);
  },

  /** The edit of a product with the name cleared and saved: the form (name, category, description) and the message of the field. */
  async edit(page: Page) {
    await openProductsLab(page);
    await page
      .getByRole("button", { exact: true, name: "Editar Camiseta do teste" })
      .click();
    await page.getByRole("dialog", { name: "Camiseta do teste" }).waitFor();
    await page.getByLabel("Nome do produto").fill("");
    await page.getByRole("button", { name: "Salvar alterações" }).click();
    await page.getByText("Informe o nome do produto.").waitFor();
    await showScreenAlone(page);
  },

  /** A new product in one step: name, price, stock and cost, with "Mais detalhes" closed (AC-24). */
  async create(page: Page) {
    await openProductsLab(page);
    await page.getByRole("button", { name: "Novo produto" }).first().click();
    await page.getByRole("dialog", { name: "Novo produto" }).waitFor();
    await showScreenAlone(page);
  },

  /** The product open with no connection: the strip with "Tentar agora" and the save button off with its reason. */
  async offline(page: Page) {
    await openProductsLab(page);
    await page
      .getByRole("button", { exact: true, name: "Editar Camiseta do teste" })
      .click();
    await page.getByRole("dialog", { name: "Camiseta do teste" }).waitFor();
    // the lab's network control is under the veil of the dialog: switched by the page
    await page
      .getByLabel("Rede disponível")
      .evaluate((box) => (box as HTMLInputElement).click());
    await page.getByRole("button", { name: "Tentar agora" }).waitFor();
    await showScreenAlone(page);
  },

  /** The list of the seeded catalog. */
  async list(page: Page) {
    await openProductsLab(page);
    await showScreenAlone(page);
  },

  /**
   * The confirmation of "Excluir" of an archived product whose name is the longest of the seeded catalog (67 letters, a
   * seeded product archived here by the test): the title, the hint and the stacked buttons have to break lines.
   */
  async deleteArchived(page: Page) {
    await page.clock.setFixedTime(NOW);
    await openProductsLab(page);
    await page.route("**/rpc/product/archive", (route: Route) =>
      route.fulfill(
        rpc({
          changed: true,
          product: {
            archivedAt: NOW.toISOString(),
            categoryId: id(12),
            createdAt: new Date(NOW.getTime() - DAY).toISOString(),
            deletedAt: null,
            description: null,
            id: id(24),
            name: LONG_NAME,
            organizationId: id(1),
            status: "archived",
            updatedAt: NOW.toISOString(),
            version: 2,
          },
        })
      )
    );
    await menuOf(page, LONG_NAME).click();
    await page.getByRole("menuitem", { name: "Arquivar" }).click();
    await page.getByRole("tab", { name: "Arquivados" }).click();
    await menuOf(page, LONG_NAME).click();
    await page.getByRole("menuitem", { name: "Excluir…" }).click();
    const dialog = page.getByRole("dialog", {
      name: `Excluir produto “${LONG_NAME}”?`,
    });
    await dialog
      .getByText("Este produto libera 1 variante do seu plano.")
      .waitFor();
    await dialog
      .getByLabel("Digite o nome do produto para confirmar")
      .fill(LONG_NAME);
    await showScreenAlone(page);
  },

  /** The images panel with two images, the second one asking whether to remove it (the open state, with its buttons). */
  async media(page: Page) {
    await openMediaPanel(page);
    await chooseImageAction(page, 2, "Remover");
    await page
      .getByRole("group", { name: "Confirmar remoção de imagem 2" })
      .waitFor();
    await showScreenAlone(page);
  },

  /** The images panel with the order arrows and the "…" menu on each image (the exercise opens and closes the menu). */
  async mediaList(page: Page) {
    await openMediaPanel(page);
    await showScreenAlone(page);
  },

  /** The SKU and the list price of three variants, each section with the one button at the end of its list. */
  async variantsSections(page: Page) {
    await openProductsLab(page);
    await serveVariants(page, CONFIGURED_VARIANTS);
    await openVariants(page);
    await page.getByRole("button", { name: "Salvar SKUs" }).waitFor();
    await showScreenAlone(page);
  },

  /** The first step of the import: two lines of text, the choice of the file and the template, no file yet. */
  async importFile(page: Page) {
    await openProductsLab(page);
    await page.getByRole("button", { name: "Importar planilha" }).click();
    const dialog = page.getByRole("dialog", { name: "Importar planilha" });
    await dialog.getByText("Escolha um arquivo primeiro.").waitFor();
    await showScreenAlone(page);
  },

  /** The first step of the entry of stock by spreadsheet: the dialog of the import with "Dar entrada em produtos que já existem" chosen, no file yet. */
  async importReceiptFile(page: Page) {
    await openProductsLab(page);
    await page.getByRole("button", { name: "Importar planilha" }).click();
    const dialog = page.getByRole("dialog", { name: "Importar planilha" });
    await dialog
      .getByText("Dar entrada em produtos que já existem", { exact: true })
      .click();
    await dialog.getByText("Escolha um arquivo primeiro.").waitFor();
    await dialog
      .getByText("Soma ao estoque de produtos que já existem")
      .waitFor();
    await showScreenAlone(page);
  },

  /** An image picked: the crop area drawn with the area adjusted, the variants to tie it to, and the send button on. */
  async mediaCrop(page: Page) {
    await openMediaPanel(page);
    await page.getByLabel("Escolher imagem").setInputFiles({
      buffer: solidPng(480, 320),
      mimeType: "image/png",
      name: "foto.png",
    });
    await page
      .getByRole("button", {
        name: "Área de recorte. Arraste ou use as setas para ajustar.",
      })
      .waitFor();
    await page.getByRole("button", { name: "Ajustar com o dedo" }).click();
    await showScreenAlone(page);
  },

  /** The options picked and the first combination added (the tallest form). */
  async variantsForm(page: Page) {
    await openProductsLab(page);
    await openVariants(page);
    await page.getByText("Cor", { exact: true }).click();
    await page.getByLabel("Valores de Cor").fill("Azul\nPreta");
    await page.getByRole("button", { name: "Adicionar combinação" }).click();
    await page.getByRole("button", { name: "Remover combinação 1" }).waitFor();
    await showScreenAlone(page);
  },

  /** The preview of an import: a row that enters, one with an error, one the store has and one without category. */
  async importPreview(page: Page) {
    await openImportPreview(page, [
      "Nome;Preço de tabela;Quantidade;Categoria;Marca",
      "Caneca do teste;25,00;3;;X",
      "Boné do teste;abc;;;",
      "Calça jeans;10;;;",
      "Meia do teste;12;;Inexistente;",
    ]);
    await showScreenAlone(page);
  },

  /** The result of an import: one product in, one row out, with its table and the CSV to download. */
  async importResult(page: Page) {
    await page.route("**/rpc/product/importBatch", (route: Route) => {
      const { json } = route.request().postDataJSON() as {
        json: { rows: { productId: string; rowNumber: number }[] };
      };
      return route.fulfill(
        rpc({
          results: json.rows.map((row) => ({
            productId: row.productId,
            rowNumber: row.rowNumber,
            status: "created",
          })),
        })
      );
    });
    const dialog = await openImportPreview(page, [
      "Nome;Preço de tabela;Quantidade",
      "Caneca do teste;25,00;3",
      "Boné do teste;abc;",
    ]);
    await dialog.getByRole("button", { name: "Importar 1 produto" }).click();
    await dialog.getByText("Passo 4 de 4 · Resultado").waitFor();
    await showScreenAlone(page);
  },
};
