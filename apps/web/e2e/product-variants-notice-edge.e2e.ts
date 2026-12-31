/// <reference lib="dom" />
import type { Locator, Page, Route } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { serveHealth, WORKER_MARK } from "./worker-mark";

/**
 * In the tab "Variantes" of the product dialog only a SECTION that opens the panel loses the line and the space above:
 * a notice that opens it (the failed read, in red or in yellow, and the success after the save) keeps its border on the
 * four sides and the same space above and below. Measured by computed style, on the real route with the API answered by the
 * test, at 320 and 1280 px, in the light and in the dark theme.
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
const DARK = /\bdark\b/;

const VIEWPORTS = [
  { height: 740, width: 320 },
  { height: 800, width: 1280 },
] as const;
const SCHEMES = ["light", "dark"] as const;

const PRODUCT = {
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
  productId: PRODUCT.id,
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

const CONFIGURED = {
  configured: true,
  options: [],
  productId: PRODUCT.id,
  productVersion: 2,
  variants: [
    {
      id: id(61),
      isDefault: false,
      listPrice: null,
      position: 1,
      sku: null,
      values: [
        { optionName: "color", optionValueId: id(40), optionValueName: "Azul" },
      ],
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

/** An answer the client does not try again by itself: the notice is on screen at once. */
const refused = (code: string, status: number) =>
  rpc({ code, defined: false, message: code, status }, status);

type Handler = (route: Route) => Promise<void>;

async function openVariants(
  page: Page,
  scheme: (typeof SCHEMES)[number],
  handlers: Record<string, Handler>
) {
  await page.emulateMedia({ colorScheme: scheme });
  await page.clock.setFixedTime(NOW);
  await page.route("**/api/auth/get-session", (route) =>
    route.fulfill({
      body: JSON.stringify({ session: { id: "s" }, user: { id: "u" } }),
      contentType: "application/json",
      headers: { ...WORKER_MARK },
    })
  );
  await serveHealth(page);
  const answers: Record<string, Handler> = {
    "category/list": (route) => route.fulfill(rpc({ categories: [] })),
    "organization/listMine": (route) =>
      route.fulfill(rpc({ organizations: [ORGANIZATION] })),
    "product/list": (route) => route.fulfill(rpc({ products: [PRODUCT] })),
    ...handlers,
  };
  await page.route("**/rpc/**", (route) => {
    const procedure = new URL(route.request().url()).pathname.replace(
      "/rpc/",
      ""
    );
    const answer = answers[procedure];
    return answer ? answer(route) : route.abort("internetdisconnected");
  });
  await page.goto("/products");
  await page
    .getByRole("button", { name: `Mais ações para ${PRODUCT.name}` })
    .click();
  await page.getByRole("menuitem", { name: "Variantes" }).click();
  if (scheme === "dark") {
    await expect(page.locator("html")).toHaveClass(DARK);
  } else {
    await expect(page.locator("html")).not.toHaveClass(DARK);
  }
  return page.getByRole("dialog", { name: PRODUCT.name });
}

async function configure(page: Page) {
  await page.getByRole("checkbox", { name: "Cor" }).click();
  await page.getByLabel("Valores de Cor").fill("Azul");
  await page.getByRole("button", { name: "Adicionar combinação" }).click();
  await page.getByRole("combobox", { exact: true, name: "Cor" }).click();
  await page.getByRole("option", { exact: true, name: "Azul" }).click();
  await page.getByRole("listbox").waitFor({ state: "detached" });
  await page.getByRole("button", { name: "Salvar variantes" }).click();
}

const edges = (locator: Locator) =>
  locator.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      borderBottom: style.borderBottomWidth,
      borderLeft: style.borderLeftWidth,
      borderRight: style.borderRightWidth,
      borderTop: style.borderTopWidth,
      paddingBottom: style.paddingBottom,
      paddingTop: style.paddingTop,
    };
  });

/** The notice opens the panel and is whole: the four borders, and the space above equal to the one below. */
async function expectWholeFirstNotice(notice: Locator) {
  await expect(notice).toBeVisible();
  expect(
    await notice.evaluate(
      (element) => element === element.parentElement?.firstElementChild
    )
  ).toBe(true);
  expect(await edges(notice)).toEqual({
    borderBottom: "1px",
    borderLeft: "1px",
    borderRight: "1px",
    borderTop: "1px",
    paddingBottom: "10px",
    paddingTop: "10px",
  });
}

const skuSection = (dialog: Locator) =>
  dialog.getByRole("region", { name: "SKU das variantes" });

async function expectSeparatedSection(dialog: Locator) {
  expect(await edges(skuSection(dialog))).toMatchObject({
    borderTop: "1px",
    paddingTop: "16px",
  });
}

async function expectBareSection(dialog: Locator) {
  await expect(skuSection(dialog)).toBeVisible();
  expect(await edges(skuSection(dialog))).toMatchObject({
    borderTop: "0px",
    paddingTop: "0px",
  });
}

const retryNotice = (dialog: Locator) =>
  dialog.locator('[data-slot="alert"]').filter({
    has: dialog.page().getByRole("button", { name: "Tentar novamente" }),
  });

for (const viewport of VIEWPORTS) {
  for (const scheme of SCHEMES) {
    test.describe(`a ${viewport.width} px, tema ${scheme}`, () => {
      test.beforeEach(async ({ page }) => {
        await page.setViewportSize(viewport);
      });

      test("a leitura que falhou abre o painel com o aviso vermelho inteiro", async ({
        page,
      }) => {
        const dialog = await openVariants(page, scheme, {
          "product/getVariants": (route) =>
            route.fulfill(refused("NOT_FOUND", 404)),
        });
        await expectWholeFirstNotice(retryNotice(dialog));
        await expect(retryNotice(dialog)).toHaveAttribute("role", "alert");
      });

      test("a releitura que falhou abre o painel com o aviso amarelo inteiro, e a seção de baixo segue separada", async ({
        page,
      }) => {
        let reads = 0;
        const dialog = await openVariants(page, scheme, {
          "product/configureVariants": (route) =>
            route.fulfill(refused("CONFLICT", 409)),
          "product/getVariants": (route) => {
            reads += 1;
            return route.fulfill(
              reads === 1 ? rpc(UNCONFIGURED) : refused("NOT_FOUND", 404)
            );
          },
        });
        await expectBareSection(dialog);
        await configure(page);
        const notice = retryNotice(dialog);
        await expectWholeFirstNotice(notice);
        await expect(notice).toHaveAttribute("role", "status");
        await expectSeparatedSection(dialog);
      });

      test("o salvo abre o painel com o aviso verde inteiro, e a seção de baixo segue separada", async ({
        page,
      }) => {
        const dialog = await openVariants(page, scheme, {
          "product/configureVariants": (route) =>
            route.fulfill(
              rpc({
                configuration: CONFIGURED,
                product: { ...PRODUCT, version: 2 },
              })
            ),
          "product/getVariants": (route) => route.fulfill(rpc(UNCONFIGURED)),
        });
        await expectBareSection(dialog);
        await configure(page);
        await expectWholeFirstNotice(
          dialog
            .locator('[data-slot="alert"]')
            .filter({ hasText: "Variantes configuradas e salvas." })
        );
        await expectSeparatedSection(dialog);
      });
    });
  }
}
