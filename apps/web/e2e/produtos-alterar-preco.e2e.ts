/// <reference lib="dom" />
import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { serveHealth, WORKER_MARK } from "./worker-mark";

/**
 * "Alterar preço" in the menu of a product of one variant: the dialog opens on "Variantes" with the focus on the list
 * price once the variants are read, also after a failed read, and leaves the focus of who went elsewhere meanwhile.
 */
const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};
const NOW = new Date("2026-10-14T12:00:00-03:00");
const STAMP = NOW.toISOString();
const PRODUCT_ID = "0199c2d0-0000-7000-8000-000000000021";
const VARIANT_ID = "0199c2d0-0000-7000-8000-000000000031";
const PRICE_FIELD = "Preço de tabela · Variante padrão";
const rpc = (json: unknown) => ({
  body: JSON.stringify({ json, meta: [] }),
  contentType: "application/json",
  headers: { ...WORKER_MARK },
});

interface Store {
  failures: number;
  price: string | null;
  release: () => void;
}

async function openList(page: Page, { failures = 0, hold = false } = {}) {
  let release: () => void = () => undefined;
  const held = hold
    ? new Promise<void>((resolve) => {
        release = resolve;
      })
    : Promise.resolve();
  const store: Store = { failures, price: null, release: () => release() };
  const product = () => ({
    archivedAt: null,
    categoryId: null,
    createdAt: STAMP,
    deletedAt: null,
    description: null,
    id: PRODUCT_ID,
    name: "Camiseta",
    organizationId: ORGANIZATION.id,
    status: "active",
    updatedAt: STAMP,
    variants: [{ listPrice: store.price, sku: null, values: [] }],
    version: 1,
  });
  const configuration = () => ({
    configured: false,
    options: [],
    productVersion: 1,
    variants: [
      {
        id: VARIANT_ID,
        isDefault: true,
        listPrice: store.price,
        position: null,
        sku: null,
        values: [],
      },
    ],
  });
  await page.clock.setFixedTime(NOW);
  await serveHealth(page);
  await page.route("**/api/auth/get-session", (route) =>
    route.fulfill({
      body: JSON.stringify({ session: { id: "s" }, user: { id: "u" } }),
      contentType: "application/json",
      headers: { ...WORKER_MARK },
    })
  );
  await page.route("**/rpc/**", async (route) => {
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
        return route.fulfill(rpc({ products: [product()] }));
      case "product/getVariants":
        await held;
        if (store.failures > 0) {
          store.failures -= 1;
          // a refusal the app does not send again by itself
          return route.fulfill({
            ...rpc({
              code: "BAD_REQUEST",
              defined: false,
              message: "Bad Request",
              status: 400,
            }),
            status: 400,
          });
        }
        return route.fulfill(rpc(configuration()));
      case "product/setVariantListPrice":
        store.price = "59.90";
        return route.fulfill(
          rpc({
            changed: true,
            configuration: configuration(),
            product: product(),
          })
        );
      default:
        return route.abort("internetdisconnected");
    }
  });
  await page.goto("/products");
  await expect(
    page.getByRole("button", { exact: true, name: "Editar Camiseta" })
  ).toBeVisible();
  return store;
}

const menuOf = (page: Page) =>
  page.getByRole("button", { name: "Mais ações para Camiseta" });

async function choosePriceItem(page: Page) {
  await menuOf(page).click();
  await page.getByRole("menuitem", { name: "Alterar preço" }).click();
}

test('"Alterar preço" abre o diálogo com o foco no preço de tabela; salvar e fechar atualiza o preço na linha', async ({
  page,
}) => {
  const store = await openList(page, { hold: true });
  await choosePriceItem(page);
  const tab = page.getByRole("tab", { name: "Variantes" });
  await expect(tab).toBeFocused();
  await expect(tab).toHaveAttribute("aria-selected", "true");
  store.release();
  const field = page.getByRole("textbox", { name: PRICE_FIELD });
  await expect(field).toBeFocused();
  await expect(field).toHaveValue("");
  await expect(field).toBeInViewport({ ratio: 1 });
  await page.keyboard.type("59,90");
  await page.getByRole("button", { name: "Salvar preço" }).click();
  await expect(page.getByText("Preço salvo.")).toBeVisible();
  await page.getByRole("button", { name: "Fechar" }).last().click();
  await expect(menuOf(page)).toBeFocused();
  await expect(
    page.getByRole("button", { exact: true, name: "Editar Camiseta" })
  ).toHaveAccessibleDescription("R$ 59,90 · Sem categoria");
});

test("depois de falha e Tentar novamente, o foco vai ao preço de tabela", async ({
  page,
}) => {
  await openList(page, { failures: 1 });
  await choosePriceItem(page);
  await page.getByRole("button", { name: "Tentar novamente" }).click();
  await expect(page.getByRole("textbox", { name: PRICE_FIELD })).toBeFocused();
});

test("quem leva o foco a outro controle enquanto as variantes carregam fica nele", async ({
  page,
}) => {
  const store = await openList(page, { hold: true });
  await choosePriceItem(page);
  await expect(page.getByRole("tab", { name: "Variantes" })).toBeFocused();
  const close = page.getByRole("button", { name: "Fechar" }).last();
  await close.focus();
  store.release();
  await expect(page.getByRole("textbox", { name: PRICE_FIELD })).toBeVisible();
  // the focus moves in a timeout of 0 ms after the field is drawn: two frames later it has had its turn
  await page.evaluate(
    () =>
      new Promise<void>((done) => {
        requestAnimationFrame(() => requestAnimationFrame(() => done()));
      })
  );
  await expect(close).toBeFocused();
});
