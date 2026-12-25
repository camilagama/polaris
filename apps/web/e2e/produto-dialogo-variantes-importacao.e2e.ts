/// <reference lib="dom" />
import type { Page, Route } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { chooseImageAction, imageMenu } from "./image-actions";
import { mediaListBody, solidPng } from "./media-fixtures";
import { serveHealth, WORKER_MARK } from "./worker-mark";

/**
 * The product dialog, its variants and the spreadsheet import after the review of the interface (the real route, the
 * API answered by the test), measured with the control that opens (the menu, the collapsible), at 360 and 1280 px:
 * - the values of an option that was just checked are quiet until the field is left or a save is tried, and then
 *   the sentence and the red border come together;
 * - a section of variants (SKU, list price) has one save button at the end of the list, and it sends only what changed;
 * - the actions of an image are two arrows and a menu that, open, stays inside the window;
 * - the first step of the import has two lines of text, the choice of the file and the template, and says under the
 *   button that is off what is missing.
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
const EXAMPLE_LINE = /Exemplo de linha/;
const COLUMNS_LINE = /Colunas: Nome/;
const SAVE_AS_CSV = /Salvar como > CSV UTF-8/;
const VIEWPORTS = [
  { height: 740, name: "360", width: 360 },
  { height: 800, name: "1280", width: 1280 },
] as const;

const rpc = (json: unknown) => ({
  body: JSON.stringify({ json, meta: [] }),
  contentType: "application/json",
  headers: { ...WORKER_MARK },
});
const api = (body: unknown, status = 200) => ({
  body: typeof body === "string" ? body : JSON.stringify(body),
  contentType: "application/json",
  headers: { ...WORKER_MARK },
  status,
});

const shirt = {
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
};

const UNCONFIGURED = {
  configured: false,
  options: [],
  productId: shirt.id,
  productVersion: 1,
  variants: [
    {
      id: id(31),
      isDefault: true,
      listPrice: null,
      sku: null,
      values: [],
      version: 1,
    },
  ],
};

const variantRow = (n: number, name: string, sku: string | null = null) => ({
  id: id(60 + n),
  isDefault: false,
  listPrice: null,
  position: n,
  sku,
  values: [
    { optionName: "color", optionValueId: id(40), optionValueName: name },
  ],
  version: 1,
});

const configured = (version: number, skus: (string | null)[] = []) => ({
  configured: true,
  options: [],
  productId: shirt.id,
  productVersion: version,
  variants: [
    variantRow(1, "Azul", skus[0] ?? null),
    variantRow(2, "Preta", skus[1] ?? null),
  ],
});

type Handler = (route: Route) => Promise<void>;

async function serve(
  page: Page,
  options: {
    others?: Record<string, Handler>;
    variants: unknown;
  }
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
  await page.route("**/api/media/**", (route) =>
    route.fulfill({
      body: solidPng(96, 96, [150, 160, 170]),
      contentType: "image/png",
    })
  );
  await page.route("**/api/products/*/media**", (route) =>
    route.fulfill(api(mediaListBody(3)))
  );
  await page.route("**/rpc/**", (route) => {
    const procedure = new URL(route.request().url()).pathname.replace(
      "/rpc/",
      ""
    );
    const answers: Record<string, unknown> = {
      "category/list": { categories: [] },
      "organization/listMine": { organizations: [ORGANIZATION] },
      "product/getVariants": options.variants,
      "product/list": { products: [shirt] },
    };
    const handler = options.others?.[procedure];
    if (handler) {
      return handler(route);
    }
    return procedure in answers
      ? route.fulfill(rpc(answers[procedure]))
      : route.abort("internetdisconnected");
  });
}

async function openTab(page: Page, item: "Imagens" | "Variantes") {
  await page.goto("/products");
  await page
    .getByRole("button", { name: "Mais ações para Camiseta do teste" })
    .click();
  await page.getByRole("menuitem", { name: item }).click();
  await expect(page.getByRole("tab", { name: item })).toBeFocused();
}

/** Nothing of the page goes past the window sideways. */
async function expectNoSideScroll(page: Page, width: number) {
  const scroll = await page.evaluate(
    () => document.documentElement.scrollWidth
  );
  expect(scroll).toBeLessThanOrEqual(width);
}

for (const viewport of VIEWPORTS) {
  test.describe(`a ${viewport.name} px`, () => {
    test.beforeEach(async ({ page }) => {
      await page.setViewportSize({
        height: viewport.height,
        width: viewport.width,
      });
    });

    test("valores da opção marcada: o campo nasce quieto e, ao sair dele ou ao tentar salvar, diz o que falta com a frase", async ({
      page,
    }) => {
      await serve(page, { variants: UNCONFIGURED });
      await openTab(page, "Variantes");
      await page.getByRole("checkbox", { name: "Cor" }).click();
      const field = page.getByRole("textbox", { name: "Valores de Cor" });
      const missing = page.getByText(
        "Informe ao menos um valor, um por linha."
      );
      await expect(field).toBeVisible();
      await expect(field).not.toHaveAttribute("aria-invalid", "true");
      await expect(missing).toHaveCount(0);

      // left empty: the sentence and aria-invalid come together
      await field.focus();
      await page.getByRole("heading", { name: "Opções e combinações" }).click();
      await expect(missing).toBeVisible();
      await expect(field).toHaveAttribute("aria-invalid", "true");

      // a field that was not left yet: the tried save says it and takes the focus there
      await page.getByRole("checkbox", { name: "Cor" }).click();
      await page.getByRole("checkbox", { name: "Cor" }).click();
      await expect(missing).toHaveCount(0);
      // the button that is off for a reason stays reachable by keyboard (a tap on it does nothing: `pointer-events-none`)
      await page.getByRole("button", { name: "Salvar variantes" }).focus();
      await page.keyboard.press("Enter");
      await expect(missing).toBeVisible();
      await expect(field).toBeFocused();
      await expectNoSideScroll(page, viewport.width);
    });

    test("combinações: o título é texto, não selo, e a contagem fica à direita sem pílula", async ({
      page,
    }) => {
      await serve(page, { variants: UNCONFIGURED });
      await openTab(page, "Variantes");
      await page.getByRole("checkbox", { name: "Cor" }).click();
      await page
        .getByRole("textbox", { name: "Valores de Cor" })
        .fill("Azul\nPreta");
      await page.getByRole("button", { name: "Adicionar combinação" }).click();
      const title = page.getByText("Combinação 1", { exact: true });
      await expect(title).toBeVisible();
      await expect(title).not.toHaveAttribute("data-slot", "badge");
      const count = page.getByText("1/50", { exact: true });
      await expect(count).toBeVisible();
      await expect(count).not.toHaveAttribute("data-slot", "badge");
      expect(
        await title.evaluate((node) => getComputedStyle(node).borderRadius)
      ).toBe("0px");
      await expectNoSideScroll(page, viewport.width);
    });

    test("SKU e preço: um botão por seção, no fim da lista, que envia só o que mudou", async ({
      page,
    }) => {
      const sent: { sku: string; variantId: string; version: number }[] = [];
      let version = 2;
      await serve(page, {
        others: {
          "product/setVariantSku": (route) => {
            const body = route.request().postDataJSON().json as {
              expectedVersion: number;
              sku: string;
              variantId: string;
            };
            sent.push({
              sku: body.sku,
              variantId: body.variantId,
              version: body.expectedVersion,
            });
            version += 1;
            const skus = [
              body.variantId === id(61) ? body.sku : null,
              body.variantId === id(62) ? body.sku : null,
            ];
            return route.fulfill(
              rpc({
                changed: true,
                configuration: configured(version, skus),
                product: shirt,
              })
            );
          },
        },
        variants: configured(2),
      });
      await openTab(page, "Variantes");
      const skuSection = page.getByRole("region", {
        name: "SKU das variantes",
      });
      const priceSection = page.getByRole("region", {
        name: "Preço de tabela das variantes",
      });
      await expect(skuSection.getByRole("button")).toHaveCount(1);
      await expect(priceSection.getByRole("button")).toHaveText([
        "Usar o primeiro preço em todas",
        "Salvar preços",
      ]);
      const save = skuSection.getByRole("button", { name: "Salvar SKUs" });
      await expect(
        priceSection.getByRole("button", { name: "Salvar preços" })
      ).toBeVisible();
      // the button is at the end of the list, under the last field, and inside the window
      const last = await skuSection.getByRole("textbox").last().boundingBox();
      const box = await save.boundingBox();
      expect(box).not.toBeNull();
      expect(box?.y ?? 0).toBeGreaterThan((last?.y ?? 0) + (last?.height ?? 0));
      expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(
        viewport.width
      );

      await skuSection.getByRole("textbox").nth(1).fill("PRE-001");
      await save.click();
      await expect(skuSection.getByText("SKU salvo.")).toBeVisible();
      expect(sent).toEqual([{ sku: "PRE-001", variantId: id(62), version: 2 }]);
      await expectNoSideScroll(page, viewport.width);
    });

    test("imagens: as setas e o menu da linha; o menu aberto fica dentro da janela e Substituir pergunta antes", async ({
      page,
    }) => {
      await serve(page, { variants: configured(2) });
      await openTab(page, "Imagens");
      await expect(page.getByText("Imagem 2 de 3")).toBeVisible();
      await expect(page.getByText("Para antes")).toHaveCount(0);
      await expect(
        page.getByRole("button", { name: "Mover imagem 1 para antes" })
      ).toBeDisabled();
      await expect(
        page.getByRole("button", { name: "Mover imagem 2 para depois" })
      ).toBeEnabled();

      // the open menu: inside the window, with the two items
      await imageMenu(page, 2).click();
      const menu = page.getByRole("menu");
      await expect(menu).toBeVisible();
      const place = await menu.boundingBox();
      expect(place).not.toBeNull();
      expect(place?.x ?? -1).toBeGreaterThanOrEqual(0);
      expect((place?.x ?? 0) + (place?.width ?? 0)).toBeLessThanOrEqual(
        viewport.width
      );
      await expect(
        menu.getByRole("menuitem", { name: "Substituir imagem 2" })
      ).toBeVisible();
      await expect(
        menu.getByRole("menuitem", { name: "Remover imagem 2" })
      ).toBeVisible();
      await expectNoSideScroll(page, viewport.width);
      await page.keyboard.press("Escape");
      await expect(imageMenu(page, 2)).toBeFocused();

      await chooseImageAction(page, 2, "Substituir");
      await expect(
        page.getByRole("group", { name: "Confirmar substituição de imagem 2" })
      ).toBeVisible();
    });

    test("miniatura: a foto de fundo claro tem contorno fino de 1 px", async ({
      page,
    }) => {
      await serve(page, { variants: configured(2) });
      await openTab(page, "Imagens");
      const thumb = page.getByRole("img", {
        name: "Camiseta do teste, imagem 1",
      });
      await expect(thumb).toBeVisible();
      await expect(thumb).toHaveCSS("outline-style", "solid");
      await expect(thumb).toHaveCSS("outline-width", "1px");
      await expect(thumb).toHaveCSS("outline-offset", "-1px");
    });

    test("importar, passo 1: duas linhas, escolher e baixar; o resto no recolhível; sem arquivo a frase sob o botão desligado", async ({
      page,
    }) => {
      await serve(page, { variants: configured(2) });
      await page.goto("/products");
      await page.getByRole("button", { name: "Importar planilha" }).click();
      const dialog = page.getByRole("dialog", { name: "Importar planilha" });
      await expect(dialog.getByText("Passo 1 de 4 · Arquivo")).toBeVisible();
      await expect(
        dialog.getByText("CSV, até 500 linhas e 1 MB.")
      ).toBeVisible();
      // what is only needed while building the file is behind the collapsible, closed
      const how = dialog.getByRole("button", {
        name: "Como montar a planilha",
      });
      await expect(how).toHaveAttribute("aria-expanded", "false");
      await expect(dialog.getByText(EXAMPLE_LINE)).toBeHidden();
      await expect(dialog.getByText(COLUMNS_LINE)).toBeHidden();
      await how.click();
      await expect(how).toHaveAttribute("aria-expanded", "true");
      await expect(dialog.getByText(EXAMPLE_LINE)).toBeVisible();
      await expect(dialog.getByText(SAVE_AS_CSV)).toBeVisible();

      // the choice of the file is the standard button, not the tall one of the footer
      const pick = dialog.getByRole("button", { name: "Escolher arquivo" });
      const preview = dialog.getByRole("button", { name: "Ver a prévia" });
      const pickBox = await pick.boundingBox();
      const previewBox = await preview.boundingBox();
      expect(pickBox?.height ?? 0).toBeLessThan(previewBox?.height ?? 0);
      await expect(
        dialog.getByRole("button", { name: "Baixar modelo" })
      ).toBeVisible();

      // no file: the button is off, reachable, and the sentence under it says what is missing
      await expect(preview).toHaveAttribute("aria-disabled", "true");
      const reason = dialog.getByText("Escolha um arquivo primeiro.");
      await expect(reason).toBeVisible();
      await expect(preview).toHaveAccessibleDescription(
        "Escolha um arquivo primeiro."
      );
      const reasonBox = await reason.boundingBox();
      expect(reasonBox?.y ?? 0).toBeGreaterThanOrEqual(
        (previewBox?.y ?? 0) + (previewBox?.height ?? 0) - 1
      );
      await expectNoSideScroll(page, viewport.width);

      // a file chosen: the sentence goes and the button turns on
      await dialog.locator('input[type="file"]').setInputFiles({
        buffer: Buffer.from("Nome\r\nCamiseta básica\r\n", "utf8"),
        mimeType: "text/csv",
        name: "produtos.csv",
      });
      await expect(dialog.getByText("produtos.csv")).toBeVisible();
      await expect(reason).toHaveCount(0);
      await expect(preview).not.toHaveAttribute("aria-disabled", "true");
    });
  });
}
