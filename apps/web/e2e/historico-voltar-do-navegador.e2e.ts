/// <reference lib="dom" />

import type { Page, Route } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { applyEditor } from "./filter-bar-editor";
import { SECOND_ORGANIZATION, serve } from "./shell-server";
import { WORKER_MARK } from "./worker-mark";

/**
 * The browser's "voltar" from a sale to the Histórico, over the real shell: the detail is another page load, so what
 * gives the list back is what the tab kept. A page the browser kept whole would come back as it was with nothing
 * restored by the app: `expectLoadedByBack` says the step loaded the page again.
 */
const NOW = "2026-10-14T12:00:00.000Z";
const PHONE = { height: 640, width: 360 };
const BACK_TO = 700;
const SEARCH = "Camiseta azul";
const CUSTOMER = "Maria";
const SHORTCUT_DAY = "2026-10-14";
const KEPT_PREFIXES = ["polaris.lists.return.v1:", "polaris.sales."];
const REMOVE_PILL = /^Tirar o filtro /;
const STORE_MENU = /^Loja, conta e ajuda/;
const SALES_PATH = /^\/sales/;

const saleId = (n: number) =>
  `0199c2d0-0000-7000-8000-000000001${String(n).padStart(3, "0")}`;

const SALES = Array.from({ length: 30 }, (_, index) => ({
  cancelledAt: null,
  confirmedAt: "2026-10-14T12:00:01.000Z",
  customerId: null,
  customerName: CUSTOMER,
  hasReturns: false,
  id: saleId(index + 1),
  itemCount: 1,
  occurredAt: "2026-10-14T12:00:00.000Z",
  occurredOn: "2026-10-14",
  paymentMethod: "pix",
  status: "confirmed",
  totalDue: "10.00",
}));

interface Asked {
  customerQuery?: string;
  occurredFrom?: string;
  occurredTo?: string;
  query?: string;
  status?: string;
}

const rpc = (body: unknown) => ({
  body: JSON.stringify({ json: body, meta: [] }),
  contentType: "application/json",
  headers: { ...WORKER_MARK },
});

/**
 * The page's clock is fixed, and Playwright's clock answers no entry of `performance`: the app reads there that a load
 * is a reload, so the browser's own reading is put back after the clock is in.
 */
async function fixClockKeepingNavigation(page: Page) {
  await page.addInitScript(() => {
    Reflect.set(
      window,
      "realEntriesByType",
      performance.getEntriesByType.bind(performance)
    );
  });
  await page.clock.setFixedTime(new Date(NOW));
  await page.addInitScript(() => {
    performance.getEntriesByType = Reflect.get(window, "realEntriesByType");
  });
}

async function serveHistory(page: Page) {
  const asked: Asked[] = [];
  await fixClockKeepingNavigation(page);
  await page.setViewportSize(PHONE);
  const server = await serve(page);
  // registered after `serve`, which answers an empty list: the latest route wins
  await page.route("**/rpc/sale/list", (route: Route) => {
    asked.push((route.request().postDataJSON() as { json: Asked }).json);
    return route.fulfill(rpc({ hasMore: false, sales: SALES }));
  });
  return { asked, server };
}

const bar = (page: Page) =>
  page.getByRole("search", { exact: true, name: "Filtrar vendas" });
const periodButton = (page: Page) =>
  page.locator(
    'search[aria-label="Filtrar vendas"] button[aria-label^="Período"]'
  );
const pills = (page: Page) =>
  bar(page).getByRole("button", { name: REMOVE_PILL });
const title = (page: Page) =>
  page.getByRole("heading", { exact: true, name: "Histórico de vendas" });
const saleLink = (page: Page, n: number) =>
  page.locator(`[data-sale-id="${saleId(n)}"] a`);

async function choosePeriod(page: Page, preset: string) {
  await periodButton(page).click();
  await page.getByRole("button", { exact: true, name: preset }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

async function openFilter(page: Page, field: string) {
  await bar(page).getByRole("button", { exact: true, name: "Filtrar" }).click();
  await page
    .getByRole("menu", { name: "Filtrar por" })
    .getByRole("menuitem", { name: new RegExp(`^${field}`) })
    .click();
  const editor = page.getByRole("dialog", { name: field });
  await expect(editor).toBeVisible();
  return editor;
}

async function chooseSituation(page: Page, situation: string) {
  const editor = await openFilter(page, "Situação");
  await editor.getByRole("button", { exact: true, name: situation }).click();
  await applyEditor(page, editor);
  await expect(editor).toBeHidden();
}

async function typeIn(page: Page, field: string, text: string) {
  const editor = await openFilter(page, field);
  await editor.getByRole("textbox", { name: field }).fill(text);
  await applyEditor(page, editor);
  await expect(editor).toBeHidden();
}

/** Scrolls the list and opens a sale from the middle of the screen. */
async function openASaleFromTheMiddle(page: Page) {
  await expect(saleLink(page, 30)).toBeAttached();
  await page.evaluate((top) => window.scrollTo({ top }), BACK_TO);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(BACK_TO);
  const shown = await page.evaluate(() => {
    const links = [...document.querySelectorAll("[data-sale-id] a")];
    const middle = links.find((link) => {
      const box = link.getBoundingClientRect();
      return box.top > window.innerHeight / 3;
    });
    return middle?.closest("[data-sale-id]")?.getAttribute("data-sale-id");
  });
  await page.locator(`[data-sale-id="${shown}"] a`).click();
  await expect(
    page.getByRole("link", { name: "Voltar para o histórico" })
  ).toBeVisible();
}

async function stepBack(page: Page) {
  await page.goBack();
  await expect(title(page)).toBeVisible();
}

/** A page kept whole by the browser would report the load that first made it, not a step back. */
async function expectLoadedByBack(page: Page) {
  expect(
    await page.evaluate(
      () =>
        (
          performance.getEntriesByType(
            "navigation"
          )[0] as PerformanceNavigationTiming
        ).type
    )
  ).toBe("back_forward");
}

/** Neither the address nor the state of the step carries what was searched. */
async function expectNothingInTheStep(page: Page) {
  const step = await page.evaluate(() => ({
    address: decodeURIComponent(window.location.href),
    state: JSON.stringify(window.history.state),
  }));
  for (const text of [SEARCH, CUSTOMER]) {
    expect(step.address).not.toContain(text);
    expect(step.state ?? "").not.toContain(text);
  }
}

const keptInTheTab = (page: Page) =>
  page.evaluate(
    (prefixes) =>
      Object.keys(sessionStorage).filter((key) =>
        prefixes.some((prefix) => key.startsWith(prefix))
      ),
    KEPT_PREFIXES
  );

async function expectClean(page: Page, asked: Asked[]) {
  await expect(saleLink(page, 1)).toBeVisible();
  await expect(pills(page)).toHaveCount(0);
  await expect(periodButton(page)).toHaveAccessibleName(
    "Período, Escolher período"
  );
  expect(asked.at(-1)).not.toHaveProperty("customerQuery");
  expect(asked.at(-1)).not.toHaveProperty("query");
  expect(asked.at(-1)).not.toHaveProperty("occurredFrom");
  expect(asked.at(-1)).not.toHaveProperty("status");
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
}

/** A list with a customer searched, scrolled, and a sale opened from it. */
async function leftWithACustomer(page: Page) {
  await page.goto("/sales/history");
  await typeIn(page, "Cliente", CUSTOMER);
  await openASaleFromTheMiddle(page);
}

/**
 * The control of the tests that expect nothing back: the step back gives the customer to who left it, and the sale is
 * opened again, so what the test changes next is the only reason for a clean list.
 */
async function leftASecondTime(page: Page) {
  await leftWithACustomer(page);
  await stepBack(page);
  await expect(pills(page)).toHaveCount(1);
  await openASaleFromTheMiddle(page);
}

test("o voltar do navegador devolve período, situação, busca e a posição", async ({
  page,
}) => {
  const { asked } = await serveHistory(page);
  await page.goto("/sales/history");
  await choosePeriod(page, "7 dias");
  await chooseSituation(page, "Confirmadas");
  await typeIn(page, "Produto vendido", SEARCH);
  await typeIn(page, "Cliente", CUSTOMER);
  await expect.poll(() => asked.at(-1)?.customerQuery).toBe(CUSTOMER);
  const left = asked.at(-1);
  const period = await periodButton(page).getAttribute("aria-label");
  const chosen = await pills(page).count();
  await openASaleFromTheMiddle(page);
  const readsBefore = asked.length;

  await stepBack(page);

  await expectLoadedByBack(page);
  await expect.poll(() => asked.length).toBeGreaterThan(readsBefore);
  expect(asked.at(-1)).toEqual(left);
  await expect(periodButton(page)).toHaveAttribute("aria-label", period ?? "");
  await expect(pills(page)).toHaveCount(chosen);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(BACK_TO);
  await expectNothingInTheStep(page);
});

test("quem veio de um atalho com período recebe o período que escolheu depois", async ({
  page,
}) => {
  const { asked } = await serveHistory(page);
  await page.goto("/customers");
  await expect(
    page.getByRole("heading", { level: 1, name: "Clientes" })
  ).toBeVisible();
  // what a shortcut of the Início does (`navigateInApp`): a new step of this document, the period in its state
  await page.evaluate((day) => {
    history.pushState(
      { historyPeriod: { from: day, to: day } },
      "",
      "/sales/history"
    );
    dispatchEvent(new PopStateEvent("popstate"));
  }, SHORTCUT_DAY);
  await expect.poll(() => asked.at(-1)?.occurredFrom).toBe(SHORTCUT_DAY);
  await choosePeriod(page, "Este mês");
  await expect.poll(() => asked.at(-1)?.occurredFrom).not.toBe(SHORTCUT_DAY);
  const left = asked.at(-1);
  await openASaleFromTheMiddle(page);
  const readsBefore = asked.length;

  await stepBack(page);

  await expectLoadedByBack(page);
  await expect.poll(() => asked.length).toBeGreaterThan(readsBefore);
  expect(asked.at(-1)).toEqual(left);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(BACK_TO);
});

test("recarregar depois de voltar não traz filtro antigo", async ({ page }) => {
  const { asked } = await serveHistory(page);
  await leftWithACustomer(page);
  await stepBack(page);
  await expect(pills(page)).toHaveCount(1);

  await page.reload();
  await expect(title(page)).toBeVisible();

  await expectClean(page, asked);
});

test("abrir pelo menu ou digitar o endereço não traz filtro antigo", async ({
  page,
}) => {
  const { asked } = await serveHistory(page);
  await leftASecondTime(page);
  await page
    .getByRole("navigation", { name: "Destinos" })
    .getByRole("link", { name: "Histórico" })
    .click();
  await expect(title(page)).toBeVisible();
  await expectClean(page, asked);

  await leftWithACustomer(page);
  await page.goto("/sales/history");
  await expectClean(page, asked);
});

test("depois de sair da conta, o voltar até o Histórico não devolve nada", async ({
  page,
}) => {
  const { asked, server } = await serveHistory(page);
  await leftASecondTime(page);
  expect(await keptInTheTab(page)).not.toHaveLength(0);

  // "Sair" reads the work kept on the device: it answers once the app has opened it
  await expect(page.locator(".sync-status")).toContainText(
    "Tudo sincronizado",
    { timeout: 20_000 }
  );
  await page.getByRole("button", { name: STORE_MENU }).click();
  await page.getByRole("menuitem", { name: "Sair" }).click();
  await expect.poll(() => new URL(page.url()).pathname).not.toMatch(SALES_PATH);
  expect(await keptInTheTab(page)).toHaveLength(0);

  // the same person signs in again and walks back to the step of the list
  server.signOutCalls = 0;
  await page.goBack();
  await expect(
    page.getByRole("link", { name: "Voltar para o histórico" })
  ).toBeVisible();
  await stepBack(page);
  await expectClean(page, asked);
});

for (const who of [
  {
    change: (page: Page) =>
      page.route("**/api/auth/get-session", (route) =>
        route.fulfill({
          body: JSON.stringify({
            user: { email: "outra@exemplo.com.br", id: "outra-pessoa" },
          }),
          contentType: "application/json",
          headers: { ...WORKER_MARK },
        })
      ),
    name: "outra pessoa na conta",
  },
  {
    change: (page: Page) =>
      page.route("**/rpc/organization/listMine", (route) =>
        route.fulfill(rpc({ organizations: [SECOND_ORGANIZATION] }))
      ),
    name: "outra loja",
  },
] as const) {
  test(`o voltar não devolve nada com ${who.name}`, async ({ page }) => {
    const { asked } = await serveHistory(page);
    await leftASecondTime(page);
    await who.change(page);

    await stepBack(page);

    await expectLoadedByBack(page);
    await expectClean(page, asked);
  });
}
