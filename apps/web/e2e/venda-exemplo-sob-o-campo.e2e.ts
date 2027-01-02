/// <reference lib="dom" />
import type { Locator, Page } from "@playwright/test";
import { expect } from "@playwright/test";
import {
  DETAIL_SALE_ID,
  openSaleAction,
  saleDetailAnswers,
} from "../e2e-pwa/sale-detail-fixture";
import {
  assertNoPageScroll,
  assertNothingClipped,
  expectReflowFont,
  openReflowViewport,
  reflowTest,
  skipOutsideChromium,
} from "./reflow";
import { serveHealth, WORKER_MARK } from "./worker-mark";

/**
 * The example of the fields "Produto ou variante" and "Cliente" of a sale: in the field while its group has 15 rem or
 * more, in a line of its own under the field below that (320 px with the browser font at 20 px). The real routes, the
 * API answered here. Synthetic data only.
 */
skipOutsideChromium();

const PRODUCT_HINT = "Produto, variante ou SKU";
const CUSTOMER_HINT = "Nome, telefone ou e-mail";
const NARROW_BELOW_REM = 15;
const SLACK = 1;
const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};
const NOW = new Date("2026-10-14T12:00:00-03:00");
const CREATED_AT = new Date(NOW.getTime() - 86_400_000).toISOString();
const SHIRT = {
  isDefaultVariant: true,
  listPrice: "50.00",
  movingAverageCost: null,
  productId: "0199c2d0-0000-7000-8000-0000000000b0",
  productName: "Camiseta do teste",
  productStatus: "active",
  quantity: 3,
  sku: "CAM-1",
  updatedAt: null,
  values: [],
  variantId: "0199c2d0-0000-7000-8000-0000000000b1",
  version: 1,
};
const SHIRT_OPTION = /Camiseta do teste/;
const CHANGE_SHIRT = /^Trocar variante de Camiseta do teste/;
const CUSTOMER = {
  anonymizedAt: null,
  archivedAt: null,
  createdAt: CREATED_AT,
  email: null,
  id: "0199c2d0-0000-7000-8000-000000000901",
  name: "João Lima",
  notes: null,
  organizationId: ORGANIZATION.id,
  phone: "11988887777",
  status: "active",
  updatedAt: CREATED_AT,
  version: 1,
};
const CUSTOMER_CONTACT = "(11) 98888-7777";
const WIDE = [
  { fontPixels: 16, width: 320 },
  { fontPixels: 16, width: 360 },
] as const;
const DESKTOP = { fontPixels: 16, width: 1280 } as const;

const rpc = (json: unknown) => ({
  body: JSON.stringify({ json, meta: [] }),
  contentType: "application/json",
  headers: { ...WORKER_MARK },
});

async function open(
  page: Page,
  path: string,
  answers: Record<string, unknown>,
  view: { fontPixels: number; width: number }
) {
  await openReflowViewport(page, view);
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
    const found = answers[procedure];
    return found === undefined
      ? route.abort("internetdisconnected")
      : route.fulfill(rpc(found));
  });
  await page.clock.setFixedTime(NOW);
  await page.goto(path);
  await expectReflowFont(page, view.fontPixels);
}

async function openNewSale(
  page: Page,
  view: { fontPixels: number; width: number }
) {
  await open(
    page,
    "/sales",
    {
      "category/list": { categories: [] },
      "inventory/listBalances": { entries: [SHIRT], nextCursor: null },
      "organization/listMine": { organizations: [ORGANIZATION] },
      "paymentProfile/list": { profiles: [] },
      "product/list": { products: [] },
    },
    view
  );
  const field = page.getByRole("combobox", { name: "Produto ou variante" });
  await expect(field).toBeVisible();
  return field;
}

/** The item chosen and then "Trocar": the field comes back with the focus and the list open over what follows it. */
async function changeItem(page: Page, field: Locator) {
  await field.click();
  await page.getByRole("option", { name: SHIRT_OPTION }).click();
  await page.getByRole("button", { name: CHANGE_SHIRT }).click();
  await expect(field).toBeFocused();
}

async function openCustomerDialog(
  page: Page,
  action: "Associar cliente" | "Trocar cliente",
  view: { fontPixels: number; width: number }
) {
  const detail = saleDetailAnswers({ withReturn: true });
  const answers: Record<string, unknown> = {
    ...detail,
    "customer/list": { customers: [CUSTOMER] },
    "organization/listMine": { organizations: [ORGANIZATION] },
  };
  if (action === "Associar cliente") {
    const nobody = { customerId: null, version: 0 };
    answers["sale/get"] = {
      ...(detail["sale/get"] as Record<string, unknown>),
      customer: nobody,
    };
    answers["sale/getCustomerLink"] = {
      current: nobody,
      history: [],
      saleId: DETAIL_SALE_ID,
    };
  }
  await open(page, `/sales/detail?saleId=${DETAIL_SALE_ID}`, answers, view);
  await expect(page.locator("[data-sale-customer]")).toBeVisible();
  await openSaleAction(page, action);
  const dialog = page.getByRole("dialog", { name: action });
  const field = dialog.getByRole("combobox", { exact: true, name: "Cliente" });
  await expect(field).toBeVisible();
  return { dialog, field };
}

/** The group of the field in rem, whether the placeholder fits in the input, and where the line under it sits. */
const measure = (field: Locator) =>
  field.evaluate((input: HTMLInputElement) => {
    const group = input.parentElement as HTMLElement;
    const rem = Number.parseFloat(
      getComputedStyle(document.documentElement).fontSize
    );
    const style = getComputedStyle(input);
    const context = document.createElement("canvas").getContext("2d");
    let placeholderWidth = Number.POSITIVE_INFINITY;
    if (context) {
      context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      placeholderWidth = context.measureText(input.placeholder).width;
    }
    const ids = input.getAttribute("aria-describedby")?.split(" ") ?? [];
    const note = document.getElementById(ids.at(-1) ?? "");
    return {
      groupRem: group.getBoundingClientRect().width / rem,
      noteLines: note
        ? note.getBoundingClientRect().height /
          Number.parseFloat(getComputedStyle(note).lineHeight)
        : 0,
      noteOverflow: note ? note.scrollWidth - note.clientWidth : 0,
      noteUnderField: note
        ? note.getBoundingClientRect().top -
          group.getBoundingClientRect().bottom
        : 0,
      placeholderSpare:
        input.clientWidth -
        Number.parseFloat(style.paddingLeft) -
        Number.parseFloat(style.paddingRight) -
        placeholderWidth,
    };
  });

async function expectHintUnder(page: Page, field: Locator, hint: string) {
  await expect(field).toHaveAttribute("placeholder", "Buscar");
  await expect(field).toHaveAccessibleDescription(hint);
  await expect(page.getByText(hint, { exact: true })).toBeVisible();
  const state = await measure(field);
  expect(state.groupRem).toBeLessThan(NARROW_BELOW_REM);
  expect(state.noteLines).toBeCloseTo(1, 1);
  expect(state.noteOverflow).toBeLessThanOrEqual(0);
  expect(state.noteUnderField).toBeGreaterThanOrEqual(0);
  expect(state.placeholderSpare).toBeGreaterThanOrEqual(-SLACK);
  await assertNoPageScroll(page);
}

/** The list that "Trocar" opens by itself leaves the example in sight, and a press on it does not leave the change. */
async function expectListUnder(page: Page, hint: Locator) {
  const list = page.getByRole("listbox", { name: "Variantes encontradas" });
  await expect(list).toBeVisible();
  const popup = page.locator('[data-slot="combobox-content"]');
  await expect
    .poll(async () => {
      const [line, box] = await Promise.all([
        hint.boundingBox(),
        popup.boundingBox(),
      ]);
      return (box?.y ?? 0) - ((line?.y ?? 0) + (line?.height ?? 0));
    })
    .toBeGreaterThanOrEqual(0);
  await hint.click();
  await expect(list).toBeVisible();
  await expect(
    page.getByRole("combobox", { name: "Produto ou variante" })
  ).toBeFocused();
}

async function expectHintInField(page: Page, field: Locator, hint: string) {
  await expect(field).toHaveAttribute("placeholder", hint);
  await expect(field).toHaveAccessibleDescription("");
  await expect(page.getByText(hint, { exact: true })).toHaveCount(0);
  const state = await measure(field);
  expect(
    state.groupRem,
    `grupo de ${state.groupRem.toFixed(2)} rem`
  ).toBeGreaterThanOrEqual(NARROW_BELOW_REM);
  expect(state.placeholderSpare).toBeGreaterThanOrEqual(-SLACK);
}

reflowTest(
  "a 320 px com letra de 20 px o exemplo do produto desce inteiro para uma linha sob o campo, na Nova venda e no Trocar do item",
  async ({ page }) => {
    const field = await openNewSale(page, { fontPixels: 20, width: 320 });
    await expectHintUnder(page, field, PRODUCT_HINT);
    await changeItem(page, field);
    await expectHintUnder(page, field, PRODUCT_HINT);
    await expectListUnder(page, page.getByText(PRODUCT_HINT, { exact: true }));
  }
);

for (const action of ["Associar cliente", "Trocar cliente"] as const) {
  reflowTest(
    `a 320 px com letra de 20 px, em "${action}", o exemplo do cliente fica sob o campo, e com o cliente escolhido fica só o contato`,
    async ({ page }) => {
      const { dialog, field } = await openCustomerDialog(page, action, {
        fontPixels: 20,
        width: 320,
      });
      await expectHintUnder(page, field, CUSTOMER_HINT);
      await field.click();
      await page.getByRole("option", { name: CUSTOMER.name }).click();
      await expect(field).toHaveValue(CUSTOMER.name);
      await expect(field).toHaveAccessibleDescription(CUSTOMER_CONTACT);
      await expect(
        dialog.getByText(CUSTOMER_HINT, { exact: true })
      ).toHaveCount(0);
      await assertNothingClipped(dialog);
      await dialog.getByRole("button", { name: "Limpar busca" }).click();
      await expectHintUnder(page, field, CUSTOMER_HINT);
    }
  );
}

async function wideSale(
  page: Page,
  view: { fontPixels: number; width: number }
) {
  const field = await openNewSale(page, view);
  await expectHintInField(page, field, PRODUCT_HINT);
  await changeItem(page, field);
  await expectHintInField(page, field, PRODUCT_HINT);
}

async function wideCustomer(
  page: Page,
  view: { fontPixels: number; width: number }
) {
  const { field } = await openCustomerDialog(page, "Trocar cliente", view);
  await expectHintInField(page, field, CUSTOMER_HINT);
}

for (const view of WIDE) {
  reflowTest(
    `a ${view.width} px com letra de ${view.fontPixels} px o exemplo do produto fica no campo, sem linha`,
    ({ page }) => wideSale(page, view)
  );
  reflowTest(
    `a ${view.width} px com letra de ${view.fontPixels} px o exemplo do cliente fica no campo, sem linha`,
    ({ page }) => wideCustomer(page, view)
  );
}

reflowTest(
  "a 1280 px o exemplo do produto fica no campo, sem linha",
  ({ page }) => wideSale(page, DESKTOP),
  { coarse: false }
);

reflowTest(
  "a 1280 px o exemplo do cliente fica no campo, sem linha",
  ({ page }) => wideCustomer(page, DESKTOP),
  { coarse: false }
);
