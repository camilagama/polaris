/// <reference lib="dom" />
import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { serveHealth, WORKER_MARK } from "./worker-mark";

/**
 * A search of 60 characters with no space (a code, a pasted link) read at 320 px on the screens that repeat it in the
 * "no result" sentence: the sentence breaks the word into lines, whole and inside the frame of the list.
 */
const NOW = new Date("2026-10-14T12:00:00-03:00");
const WIDTH = 320;
const HEIGHT = 740;
const LONG_QUERY = "ABCDEFGHIJ".repeat(6);
const SLACK = 0.5;

const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};
const id = (suffix: number) => `0199c2d0-0000-7000-8000-0000000001${suffix}`;
const STAMP = NOW.toISOString();
const BALANCE = {
  isDefaultVariant: true,
  listPrice: "50.00",
  movingAverageCost: "62.400000",
  productId: id(10),
  productName: "Calça jeans",
  productStatus: "active",
  quantity: 3,
  sku: null,
  updatedAt: STAMP,
  values: [],
  variantId: id(11),
  version: 1,
};
const PRODUCT = {
  archivedAt: null,
  categoryId: null,
  createdAt: STAMP,
  description: null,
  id: id(20),
  name: "Camiseta",
  organizationId: ORGANIZATION.id,
  status: "active",
  updatedAt: STAMP,
  version: 1,
};
const CUSTOMER = {
  anonymizedAt: null,
  archivedAt: null,
  createdAt: STAMP,
  email: null,
  id: id(30),
  name: "Ana",
  notes: null,
  organizationId: ORGANIZATION.id,
  phone: "11912345678",
  status: "active",
  updatedAt: STAMP,
  version: 1,
};

const rpc = (json: unknown) => ({
  body: JSON.stringify({ json, meta: [] }),
  contentType: "application/json",
  headers: { ...WORKER_MARK },
});

async function serveStore(page: Page) {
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
    switch (procedure) {
      case "organization/listMine":
        return route.fulfill(rpc({ organizations: [ORGANIZATION] }));
      case "category/list":
        return route.fulfill(rpc({ categories: [] }));
      case "inventory/listBalances": {
        const searched = route.request().postDataJSON()?.json?.query;
        return route.fulfill(
          rpc({ entries: searched ? [] : [BALANCE], nextCursor: null })
        );
      }
      case "product/list":
        return route.fulfill(rpc({ products: [PRODUCT] }));
      case "customer/list":
        return route.fulfill(rpc({ customers: [CUSTOMER] }));
      default:
        return route.abort("internetdisconnected");
    }
  });
}

function measure(page: Page, sentence: string) {
  return page.getByText(sentence, { exact: true }).evaluate((paragraph) => {
    const frame = paragraph.closest("[data-list-block]");
    if (frame === null) {
      throw new Error("the sentence is not inside the frame of a list");
    }
    const range = document.createRange();
    range.selectNodeContents(paragraph);
    const text = [...range.getClientRects()];
    const { left, right } = frame.getBoundingClientRect();
    return {
      clientWidth: paragraph.clientWidth,
      frameLeft: left,
      frameRight: right,
      lines: new Set(text.map((line) => Math.round(line.top))).size,
      pageOverflow:
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
      scrollWidth: paragraph.scrollWidth,
      textLeft: Math.min(...text.map((line) => line.left)),
      textRight: Math.max(...text.map((line) => line.right)),
    };
  });
}

const SCREENS = [
  {
    path: "/inventory",
    search: "Buscar no estoque",
    sentence: `Nenhuma variante com “${LONG_QUERY}”.`,
  },
  {
    path: "/products",
    search: "Buscar produto",
    sentence: `Nenhum produto com “${LONG_QUERY}”.`,
  },
  {
    path: "/customers",
    search: "Buscar cliente",
    sentence: `Nenhum cliente com “${LONG_QUERY}”.`,
  },
];

for (const { path, search, sentence } of SCREENS) {
  test(`a ${WIDTH} px, em ${path}, o aviso da busca longa sem espaço aparece inteiro dentro da moldura`, async ({
    page,
  }) => {
    await page.setViewportSize({ height: HEIGHT, width: WIDTH });
    await page.clock.setFixedTime(NOW);
    await serveStore(page);
    await page.goto(path);
    await page.getByRole("searchbox", { name: search }).fill(LONG_QUERY);
    await expect(page.getByText(sentence, { exact: true })).toBeVisible();

    const found = await measure(page, sentence);
    expect(found.textLeft).toBeGreaterThanOrEqual(found.frameLeft - SLACK);
    expect(
      found.textRight,
      "o texto termina dentro da moldura"
    ).toBeLessThanOrEqual(found.frameRight + SLACK);
    expect(found.scrollWidth, "nada cortado no parágrafo").toBeLessThanOrEqual(
      found.clientWidth
    );
    expect(found.lines).toBeGreaterThan(1);
    expect(found.pageOverflow, "a página não rola de lado").toBe(0);
  });
}
