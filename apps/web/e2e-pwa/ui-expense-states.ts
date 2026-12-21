/// <reference lib="dom" />
// Only types from Playwright: `ui-screens.ts` is read under Vitest by the source rules.
import type { Page, Route } from "@playwright/test";
import { showScreenAlone } from "./show-screen-alone";
import { serveLabWorker, WORKER_MARK } from "./worker-mark";

/**
 * The states of the expenses screen the interface guardrails measure: the screen in the lab of the screens
 * (`/offline-screens-lab?screen=expenses`), with the categories, the expenses of the month and the recurring rules
 * answered by the test (`page.route`), synthetic data only. A few states, as for the other screens of the lab: each
 * one starts the runtime of the lab in every context of the map, and the CI job has a limit of 30 minutes (five since the forms became dialogs, UI-H: each dialog is measured open). The voided tab and the saves are proved in
 * `e2e/expenses.e2e.ts` and in the captures of the pull request. The lab's own controls are hidden at the end of each
 * state, so what is measured is the screen alone.
 */
const ORGANIZATION_ID = "0199c2d0-0000-7000-8000-00000000a001";
const NOW = new Date("2026-10-14T12:00:00.000Z");
const uuid = (n: number) =>
  `0199c2d0-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;

const rpc = (body: unknown) => ({
  body: JSON.stringify({ json: body, meta: [] }),
  contentType: "application/json",
  headers: { ...WORKER_MARK },
});

const category = (
  n: number,
  groupKey: string,
  name: string,
  status: "active" | "archived" = "active"
) => ({
  archivedAt: status === "archived" ? NOW.toISOString() : null,
  createdAt: NOW.toISOString(),
  groupKey,
  id: uuid(n),
  name,
  organizationId: ORGANIZATION_ID,
  status,
  systemKey: null,
  updatedAt: NOW.toISOString(),
  version: 1,
});

const MARKETING = category(1, "commercial", "Marketing");
const RENT = category(2, "operational", "Aluguel");
const TAXES = category(3, "taxes", "Impostos");
const CATEGORIES = [
  MARKETING,
  RENT,
  TAXES,
  category(4, "operational", "Material de escritório", "archived"),
];

const expense = (
  n: number,
  description: string,
  amount: string,
  of: ReturnType<typeof category>,
  extra: Record<string, unknown> = {}
) => ({
  amount,
  categoryGroup: of.groupKey,
  categoryId: of.id,
  categoryName: of.name,
  competenceOn: "2026-10-05",
  createdAt: NOW.toISOString(),
  description,
  id: uuid(100 + n),
  organizationId: ORGANIZATION_ID,
  payee: null,
  recurringRuleId: null,
  saleId: null,
  status: "active",
  updatedAt: NOW.toISOString(),
  version: 1,
  voidedAt: null,
  ...extra,
});

// a recurring occurrence with a payee, a description too long for the line, and a plain one: every shape of a row
const EXPENSES = [
  expense(1, "Aluguel de outubro", "1500.50", RENT, {
    competenceOn: "2026-10-01",
    payee: "Imobiliária Centro",
    recurringRuleId: uuid(201),
  }),
  expense(
    2,
    "Anúncio no Instagram para a liquidação de primavera com a coleção nova",
    "250.00",
    MARKETING,
    { competenceOn: "2026-10-08" }
  ),
  expense(3, "DAS do Simples", "389.12", TAXES, { competenceOn: "2026-10-10" }),
];

const categoryTotal = (of: ReturnType<typeof category>, total: string) => ({
  categoryId: of.id,
  categoryName: of.name,
  count: 1,
  total,
});

const TOTALS_BY_CATEGORY = [
  categoryTotal(RENT, "1500.50"),
  categoryTotal(TAXES, "389.12"),
  categoryTotal(MARKETING, "250.00"),
];

const rule = (
  n: number,
  description: string,
  amount: string,
  of: ReturnType<typeof category>,
  extra: Record<string, unknown> = {}
) => ({
  amount,
  archivedAt: null,
  categoryGroup: of.groupKey,
  categoryId: of.id,
  categoryName: of.name,
  createdAt: NOW.toISOString(),
  description,
  endsOn: null,
  frequency: "monthly",
  generatedCount: 4,
  id: uuid(200 + n),
  nextOccurrenceOn: "2026-11-01",
  organizationId: ORGANIZATION_ID,
  payee: null,
  startsOn: "2026-07-01",
  status: "active",
  updatedAt: NOW.toISOString(),
  version: 1,
  ...extra,
});

const RULES = [
  rule(1, "Aluguel de outubro", "1500.50", RENT, {
    payee: "Imobiliária Centro",
  }),
  rule(2, "Assinatura do sistema", "49.90", MARKETING, {
    archivedAt: NOW.toISOString(),
    endsOn: "2027-06-30",
    status: "archived",
  }),
];

const byStatus = <T extends { status: string }>(
  rows: readonly T[],
  status: unknown
) =>
  rows.filter((row) => status === "all" || row.status === (status ?? "active"));

/** How the read of the month's list is answered: with the rows, never, with a 500, or with no row at all. */
type ListRead = "answered" | "empty" | "failing" | "held";

const serverFailure = () => ({
  body: JSON.stringify({
    json: {
      code: "INTERNAL_SERVER_ERROR",
      data: undefined,
      defined: false,
      message: "Internal server error",
      status: 500,
    },
    meta: [],
  }),
  contentType: "application/json",
  headers: { ...WORKER_MARK },
  status: 500,
});

function answerList(route: Route, read: ListRead, status: unknown) {
  if (read === "held") {
    return new Promise<void>(() => undefined);
  }
  if (read === "failing") {
    return route.fulfill(serverFailure());
  }
  const rows = status === "voided" || read === "empty" ? [] : EXPENSES;
  return route.fulfill(
    rpc({
      count: rows.length,
      expenses: rows,
      nextCursor: null,
      total: rows.length > 0 ? "2139.62" : "0.00",
      totalsByCategory: rows.length > 0 ? TOTALS_BY_CATEGORY : [],
    })
  );
}

async function serveExpenses(page: Page, read: ListRead) {
  await page.route("**/rpc/expense/**", (route: Route) => {
    const procedure = new URL(route.request().url()).pathname.split("/").pop();
    const input =
      (route.request().postDataJSON() as { json?: Record<string, unknown> })
        .json ?? {};
    if (procedure === "listCategories") {
      return route.fulfill(
        rpc({ categories: byStatus(CATEGORIES, input.status) })
      );
    }
    if (procedure === "listRules") {
      return route.fulfill(rpc({ rules: byStatus(RULES, input.status) }));
    }
    if (procedure === "list") {
      return answerList(route, read, input.status);
    }
    return route.abort("internetdisconnected");
  });
}

/** Starts the lab's runtime and waits for the screen with the list read. */
async function openExpensesLab(page: Page, read: ListRead = "answered") {
  // the month the screen opens on is the organization's today: keep it the month of the synthetic expenses
  await page.clock.setFixedTime(NOW);
  await serveExpenses(page, read);
  await serveLabWorker(page);
  await page.goto("/offline-screens-lab?screen=expenses");
  await page.getByLabel("Usuário").fill(`guardrails-${crypto.randomUUID()}`);
  await page.getByRole("button", { exact: true, name: "Iniciar" }).click();
  await page
    .getByTestId("message")
    .filter({ hasText: "Iniciar: ok (ready)" })
    .waitFor({ timeout: 20_000 });
  await page
    .getByRole("heading", { exact: true, level: 1, name: "Despesas" })
    .waitFor();
  if (read === "answered") {
    await page.getByText("DAS do Simples").waitFor();
  }
}

export const expenseStates = {
  /** The list of the month never answers: the rows of skeleton in the frame of the list. */
  async loading(page: Page) {
    await openExpensesLab(page, "held");
    await page
      .getByRole("status")
      .getByText("Carregando…")
      .waitFor({ state: "attached" });
    await showScreenAlone(page);
  },

  /** The month has no expense: the empty sentence of the list, not the message of a failed read. */
  async empty(page: Page) {
    await openExpensesLab(page, "empty");
    await page.getByText("Nenhuma despesa neste período.").waitFor();
    await showScreenAlone(page);
  },

  /** The read of the month failed: the message and the retry, never the empty list. */
  async error(page: Page) {
    await openExpensesLab(page, "failing");
    await page
      .getByText("Não foi possível carregar as despesas.")
      .waitFor({ timeout: 20_000 });
    await page.getByRole("button", { name: "Tentar novamente" }).waitFor();
    await showScreenAlone(page);
  },

  /** A new expense sent empty, in its dialog: the amount, the category and the description say what is missing. */
  async errors(page: Page) {
    await openExpensesLab(page);
    await page
      .getByRole("button", { exact: true, name: "Nova despesa" })
      .and(page.locator("[data-expense-new]"))
      .click();
    await page.getByRole("button", { name: "Registrar despesa" }).click();
    await page.locator("#expense-description-error").waitFor();
    await showScreenAlone(page);
  },

  /** The list of the month read: a recurring occurrence, a long description and a plain row. */
  async list(page: Page) {
    await openExpensesLab(page);
    await showScreenAlone(page);
  },

  /** The grid of months open over the list: the year arrows, the twelve months and "Este mês" are measured open. */
  async monthGrid(page: Page) {
    await openExpensesLab(page);
    await page
      .getByRole("button", {
        exact: true,
        name: "Mês de competência, Outubro de 2026",
      })
      .click();
    await page.getByRole("dialog", { name: "Mês de competência" }).waitFor();
    await page.getByRole("button", { name: "Este mês" }).waitFor();
    // `showScreenAlone` blurs the focus: the popover stays open on a blur (it closes on Escape or a press outside)
    await showScreenAlone(page);
    await page.getByRole("dialog", { name: "Mês de competência" }).waitFor();
    // the popover is not modal, so the page under it is still on screen: what is measured is the grid, not the controls
    // it covers (the checks skip what is `inert`)
    await page.evaluate(() => {
      for (const child of document.body.children) {
        if (!child.querySelector("[data-slot=popover-content]")) {
          child.setAttribute("inert", "");
        }
      }
    });
  },

  /** The Recorrentes part on its "Pausadas" filter, and the form of a new rule in its dialog. */
  async rules(page: Page) {
    await openExpensesLab(page);
    await page.getByRole("tab", { name: "Recorrentes" }).click();
    await page.getByRole("tab", { name: "Pausadas" }).click();
    await page.getByText("Assinatura do sistema").waitFor();
    await page.getByRole("button", { name: "Nova despesa recorrente" }).click();
    await page.getByLabel("Valor de cada ocorrência").waitFor();
    await showScreenAlone(page);
  },

  /** The Categorias part on its "Arquivadas" filter, and the form of a new category in its dialog. */
  async categories(page: Page) {
    await openExpensesLab(page);
    await page.getByRole("tab", { name: "Categorias" }).click();
    await page.getByRole("tab", { name: "Arquivadas" }).click();
    await page.getByText("Material de escritório").waitFor();
    await page
      .getByRole("button", { exact: true, name: "Nova categoria" })
      .click();
    await page.getByLabel("Nome da categoria").waitFor();
    await showScreenAlone(page);
  },
};
