/// <reference lib="dom" />
// Only types from Playwright: `ui-screens.ts` is read under Vitest by the source rules.
import type { Page, Route } from "@playwright/test";
import { applyEditor, onPhone } from "../e2e/filter-bar-editor";
import { serverFailure } from "./server-failure";
import { showScreenAlone } from "./show-screen-alone";
import { serveLabWorker, WORKER_MARK } from "./worker-mark";

/**
 * The states of the sales history the interface guardrails measure: the screen in the lab of the screens
 * (`/offline-screens-lab?screen=history`) over the real offline runtime, with the list answered by the test
 * (`page.route`) and synthetic data only. The lab's own controls are hidden at the end of each state, so what is
 * measured is the screen alone. A few states, for the reason the products screen gives (each one starts the
 * runtime of the lab); the detail of a sale has its own states (`ui-sale-detail-states.ts`).
 */
const id = (n: number) =>
  `0199c2d0-0000-7000-8000-000000001${String(n).padStart(3, "0")}`;

const entry = (n: number, overrides: Record<string, unknown> = {}) => ({
  cancelledAt: null,
  confirmedAt: "2026-10-14T12:00:01.000Z",
  customerId: null,
  customerName: null,
  hasReturns: false,
  id: id(n),
  itemCount: 2,
  occurredAt: "2026-10-14T12:00:00.000Z",
  occurredOn: "2026-10-14",
  paymentMethod: "pix",
  status: "confirmed",
  totalDue: "219.90",
  ...overrides,
});

export const LONG_ITEM_NAME =
  "Relógio de pulso analógico com pulseira de couro legítimo · Marrom";
const LONG_ITEM_LABEL = LONG_ITEM_NAME.replace(" · ", " — ");

// a customer, a long customer name, a cancelled sale, one with returns and one dated before it was confirmed,
// so the row shows every badge that is still one (the ordinary state, confirmed, has none in the list) and the long text.
// What was sold comes in its four forms: one item, two, three, and a row kept from before the list named the item
const SALES = [
  entry(1, {
    customerId: id(90),
    customerName: "Ângela Souza",
    firstItemLabel: "Boné",
    itemCount: 1,
  }),
  entry(2, {
    cancelledAt: "2026-10-13T12:00:00.000Z",
    firstItemLabel: "Camiseta — Azul / M",
    paymentMethod: "cash",
    status: "cancelled",
    totalDue: "20.00",
  }),
  entry(3, {
    customerId: id(91),
    customerName:
      "Maria Aparecida da Conceição Albuquerque de Oliveira Santos Filho",
    firstItemLabel: LONG_ITEM_LABEL,
    hasReturns: true,
    itemCount: 3,
    paymentMethod: "credit_card",
    totalDue: "1234.50",
  }),
  entry(4, {
    confirmedAt: "2026-10-14T12:00:01.000Z",
    occurredAt: "2026-10-10T12:00:00.000Z",
    occurredOn: "2026-10-10",
    totalDue: "80.00",
  }),
];

const WORST_NAME =
  "Maria Aparecida da Conceição Albuquerque de Oliveira Santos Filho";

// the widest support line: the longest name, the widest method, twelve items and a total of five digits
const WORST_SALES = [
  entry(5, {
    customerId: id(92),
    customerName: WORST_NAME,
    firstItemLabel: LONG_ITEM_LABEL,
    hasReturns: true,
    itemCount: 12,
    paymentMethod: "bank_transfer",
    totalDue: "12345.67",
  }),
  entry(6, {
    customerId: id(93),
    customerName: "Ana Lima",
    firstItemLabel: LONG_ITEM_LABEL,
    itemCount: 12,
    paymentMethod: "bank_transfer",
    totalDue: "12345.67",
  }),
  SALES[2],
];

// a total of seven digits leaves the date and the time less room than the column needs
const WIDE_TOTAL_SALES = [
  entry(7, {
    customerId: id(94),
    customerName: "Ana Lima",
    paymentMethod: "bank_transfer",
    totalDue: "1234567.89",
  }),
];

const rpc = (body: unknown) => ({
  body: JSON.stringify({ json: body, meta: [] }),
  contentType: "application/json",
  headers: { ...WORKER_MARK },
});

/** The calendar opens on the month of the page clock; the days these states click are in October 2026. */
const CLOCK = new Date("2026-10-23T15:00:00.000Z");

/** Starts the lab's runtime and waits for the screen; the network is the lab's checkbox. */
async function openHistoryLab(
  page: Page,
  answers: boolean,
  hold = false,
  sales: readonly unknown[] = SALES,
  hasMore = true
) {
  await page.clock.setFixedTime(CLOCK);
  if (hold) {
    // the server never answers: the list stays loading
    await page.route(
      "**/rpc/sale/list",
      () => new Promise<void>(() => undefined)
    );
  } else if (answers) {
    await page.route("**/rpc/sale/list", (route: Route) =>
      route.fulfill(rpc({ hasMore, sales }))
    );
  }
  await serveLabWorker(page);
  await page.goto("/offline-screens-lab?screen=history");
  await page.getByLabel("Usuário").fill(`guardrails-${crypto.randomUUID()}`);
  await page.getByRole("button", { exact: true, name: "Iniciar" }).click();
  await page
    .getByTestId("message")
    .filter({ hasText: "Iniciar: ok (ready)" })
    .waitFor({ timeout: 20_000 });
  await page
    .getByRole("heading", { exact: true, name: "Histórico de vendas" })
    .waitFor();
}

const bar = (page: Page) =>
  page.getByRole("search", { exact: true, name: "Filtrar vendas" });

/** Chooses a field in the "Filtrar" menu: its pill is added and its editor opens. */
async function addFilter(page: Page, field: string) {
  await bar(page).getByRole("button", { exact: true, name: "Filtrar" }).click();
  await page
    .getByRole("menu", { name: "Filtrar por" })
    .getByRole("menuitem", { name: new RegExp(`^${field}`) })
    .click();
  const popup = page.getByRole("dialog", { name: field });
  await popup.waitFor();
  return popup;
}

/** The picker of the period, the button of the title line: opened, with its calendar. */
async function openPeriod(page: Page) {
  await page
    .locator(
      'search[aria-label="Filtrar vendas"] button[aria-label^="Período"]'
    )
    .click();
  const popup = page.getByRole("dialog", { name: "Período" });
  await popup.waitFor();
  return popup;
}

export const WORST_CUSTOMER_NAME = WORST_NAME;

/** The period alone, with the server's net total of the period in the footer (the other filters take it away). */
async function openPeriodTotal(page: Page, hasMore: boolean) {
  await page.route("**/rpc/report/periodSummary", (route: Route) =>
    route.fulfill(rpc({ cards: { netSales: "123.40", salesCount: 3 } }))
  );
  await openHistoryLab(page, true, false, SALES, hasMore);
  await page.getByText("Ângela Souza").waitFor();
  const period = await openPeriod(page);
  await period.locator('button[data-day="2026-10-12"]').click();
  await period.locator('button[data-day="2026-10-05"]').click();
  await period.waitFor({ state: "hidden" });
  const footer = page.locator("[data-list-total]");
  await footer.getByText("Vendas líquidas do período").waitFor();
  await footer.locator("[data-list-total-skeleton]").waitFor({
    state: "detached",
  });
  await showScreenAlone(page);
}

export const historyStates = {
  /** The read of the list failed: the message and the retry, never the empty list. */
  async error(page: Page) {
    await page.route("**/rpc/sale/list", (route: Route) =>
      route.fulfill(serverFailure())
    );
    await openHistoryLab(page, false);
    await page
      .getByText("Não foi possível carregar as vendas.")
      .waitFor({ timeout: 20_000 });
    await page.getByRole("button", { name: "Tentar novamente" }).waitFor();
    await showScreenAlone(page);
  },

  /** The server's list: every badge, a long name, and "Carregar mais". */
  async list(page: Page) {
    await openHistoryLab(page, true);
    await page.getByText("Ângela Souza").waitFor();
    await page.getByRole("button", { name: "Carregar mais" }).waitFor();
    await showScreenAlone(page);
  },

  /** The server's list with nothing more to load: the count loses "· há mais". */
  async listComplete(page: Page) {
    await openHistoryLab(page, true, false, SALES, false);
    await page.getByText("Ângela Souza").waitFor();
    await page
      .locator("[data-list-count]")
      .getByText("4 vendas, 1 cancelada", { exact: true })
      .waitFor();
    await showScreenAlone(page);
  },

  /** One sale whose total has seven digits: the date and the time wrap after the comma, never cut. */
  async wideTotal(page: Page) {
    await openHistoryLab(page, true, false, WIDE_TOTAL_SALES);
    await page.getByText("Ana Lima").waitFor();
    await showScreenAlone(page);
  },

  /** The widest lines: a long name with "Transferência", twelve items and R$ 12.345,67, and the credit sale. */
  async worstCase(page: Page) {
    await openHistoryLab(page, true, false, WORST_SALES);
    await page.getByText("Ana Lima").waitFor();
    await showScreenAlone(page);
  },

  /** The list on its way: three rows of skeleton in the frame, and the line for the screen reader (P-14). */
  async loading(page: Page) {
    await openHistoryLab(page, false, true);
    await page
      .locator("[data-list-block]")
      .getByRole("status")
      .filter({ hasText: "Carregando…" })
      .waitFor({ state: "attached" });
    await showScreenAlone(page);
  },

  /** Without a network: the notice, the device's window of recent sales, and the search turned off. */
  async offline(page: Page) {
    await openHistoryLab(page, false);
    await page.getByLabel("Rede disponível").uncheck();
    await page.getByText("Sem conexão.").waitFor();
    await page.getByText("Ângela Souza").waitFor();
    await showScreenAlone(page);
  },

  /** The period alone, with the server's net total of the period in the footer (the other filters take it away). */
  periodTotal(page: Page) {
    return openPeriodTotal(page, true);
  },

  /** The same period total with nothing more to load in the list. */
  periodTotalComplete(page: Page) {
    return openPeriodTotal(page, false);
  },

  /** The period of the title line and the bar with two pills (Situação, Cliente) and "Limpar tudo", every editor closed. */
  async filters(page: Page) {
    await openHistoryLab(page, true);
    await page.getByText("Ângela Souza").waitFor();
    const period = await openPeriod(page);
    await period.locator('button[data-day="2026-10-12"]').click();
    await period.locator('button[data-day="2026-10-05"]').click();
    await period.waitFor({ state: "hidden" });
    const status = await addFilter(page, "Situação");
    await status
      .getByRole("button", { exact: true, name: "Canceladas" })
      .click();
    await applyEditor(page, status);
    await status.waitFor({ state: "hidden" });
    const customer = await addFilter(page, "Cliente");
    await customer.getByRole("textbox", { name: "Cliente" }).fill("Ângela");
    await customer
      .getByRole("button", { name: onPhone(page) ? "Aplicar" : "Pronto" })
      .click();
    await customer.waitFor({ state: "hidden" });
    await bar(page).getByRole("button", { name: "Limpar tudo" }).waitFor();
    await showScreenAlone(page);
  },
};
