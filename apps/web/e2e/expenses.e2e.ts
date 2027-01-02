/// <reference lib="dom" />
import type { Locator, Page, Route } from "@playwright/test";
import {
  DEFAULT_EXPENSE_CATEGORIES,
  MAX_EXPENSE_COMPETENCE_DAYS_AHEAD,
} from "@polaris/domain/expenses/expense";
import { expect, test } from "@playwright/test";
import { axeFaults } from "../e2e-pwa/ui-guardrails/measures";
import {
  datePickerButton,
  FORM_VIEWPORTS,
  openDatePicker,
  pickDate,
  touchDay,
} from "./date-pickers";
import {
  expectFormDialogLayout,
  expectKeyboardKeepsMainButton,
  FORM_WIDTHS,
  sizeFor,
} from "./form-dialog-checks";
import { expenseEditOrigin, openExpenseEdit } from "./expense-edit";
import { expectMono } from "./mono-face";
import {
  assertNoEllipsis,
  assertNoPageScroll,
  assertNothingClipped,
  expectReflowFont,
  openReflowViewport,
  reflowTest,
  skipOutsideChromium,
} from "./reflow";
import { expectSamePlaces, placesOf } from "./same-place";
import { serveLabWorker, WORKER_MARK } from "./worker-mark";

/**
 * The real expenses screen in a real browser, over a small in-memory stand-in
 * for the server's `expense.*` procedures (answered on the RPC wire format).
 * What the real server enforces is proved on PostgreSQL by the `expenses` gate.
 */
const ORGANIZATION = "0199c2d0-0000-7000-8000-00000000a001";
const uuid = (n: number) =>
  `0199c2d0-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;
const NOW = "2026-10-14T12:00:00.000Z";
const TODAY = "2026-10-14";
const TODAY_BR = "14/10/2026";
const rpcPrefix = /^\/rpc\//;
const TABULAR_NUMS = /tabular-nums/;
const COMPETENCE_TOO_FAR_AHEAD =
  "A data da despesa pode ser no máximo um ano à frente.";
const COMPETENCE_LABEL = "Data da despesa";
const daysAfterToday = (days: number) => {
  const [year = 0, month = 1, day = 1] = TODAY.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days))
    .toISOString()
    .slice(0, 10);
};

interface FakeCategory {
  archivedAt: string | null;
  createdAt: string;
  groupKey: string;
  id: string;
  name: string;
  organizationId: string;
  status: "active" | "archived";
  systemKey: string | null;
  updatedAt: string;
  version: number;
}

interface FakeExpense {
  amount: string;
  categoryGroup: string;
  categoryId: string;
  categoryName: string;
  competenceOn: string;
  createdAt: string;
  description: string;
  id: string;
  organizationId: string;
  payee: string | null;
  recurringRuleId: string | null;
  saleId: string | null;
  status: "active" | "voided";
  updatedAt: string;
  version: number;
  voidedAt: string | null;
}

interface FakeRule {
  amount: string;
  archivedAt: string | null;
  categoryGroup: string;
  categoryId: string;
  categoryName: string;
  createdAt: string;
  description: string;
  endsOn: string | null;
  frequency: "monthly" | "weekly" | "yearly";
  generatedCount: number;
  id: string;
  organizationId: string;
  payee: string | null;
  startsOn: string;
  updatedAt: string;
  version: number;
}

const pad = (value: number) => String(value).padStart(2, "0");

/** Date of occurrence `index`, counted from the start date (day clamped to the month). */
function occurrenceDate(rule: FakeRule, index: number): string {
  const [year = 0, month = 1, day = 1] = rule.startsOn.split("-").map(Number);
  if (rule.frequency === "weekly") {
    return new Date(Date.UTC(year, month - 1, day + 7 * index))
      .toISOString()
      .slice(0, 10);
  }
  const monthsAhead = rule.frequency === "monthly" ? index : 12 * index;
  const monthIndex = month - 1 + monthsAhead;
  const targetYear = year + Math.floor(monthIndex / 12);
  const targetMonth = (monthIndex % 12) + 1;
  const lastDay = new Date(Date.UTC(targetYear, targetMonth, 0)).getUTCDate();
  return `${targetYear}-${pad(targetMonth)}-${pad(Math.min(day, lastDay))}`;
}

/** The date of the next occurrence to generate, or null when the rule is over. */
function nextOccurrenceOn(rule: FakeRule): string | null {
  const date = occurrenceDate(rule, rule.generatedCount);
  return rule.endsOn !== null && date > rule.endsOn ? null : date;
}

function category(n: number, groupKey: string, name: string): FakeCategory {
  return {
    archivedAt: null,
    createdAt: NOW,
    groupKey,
    id: uuid(n),
    name,
    organizationId: ORGANIZATION,
    status: "active",
    systemKey: null,
    updatedAt: NOW,
    version: 1,
  };
}

class FakeExpenseServer {
  readonly categories = [
    category(1, "commercial", "Marketing"),
    category(2, "operational", "Aluguel"),
    category(3, "taxes", "Impostos"),
  ];
  readonly expenses: FakeExpense[] = [];
  readonly rules: FakeRule[] = [];
  calls: string[] = [];
  /** Answers the split of the total per category, as the current server does; off, as an old server that has no such field. */
  splitByCategory = false as boolean;
  listGate: Promise<void> | null = null;
  categoriesGate: Promise<void> | null = null;
  private next = 100;

  /** Like the real server: reading generates the occurrences that fell due, each an ordinary expense. */
  private generateDue() {
    for (const rule of this.rules) {
      if (rule.archivedAt !== null) {
        continue;
      }
      for (
        let date = nextOccurrenceOn(rule);
        date !== null && date <= TODAY;
        date = nextOccurrenceOn(rule)
      ) {
        this.next += 1;
        this.expenses.push({
          amount: rule.amount,
          categoryGroup: rule.categoryGroup,
          categoryId: rule.categoryId,
          categoryName: rule.categoryName,
          competenceOn: date,
          createdAt: NOW,
          description: rule.description,
          id: uuid(this.next),
          organizationId: ORGANIZATION,
          payee: rule.payee,
          recurringRuleId: rule.id,
          saleId: null,
          status: "active",
          updatedAt: NOW,
          version: 1,
          voidedAt: null,
        });
        rule.generatedCount += 1;
      }
    }
  }

  private ruleView(rule: FakeRule) {
    return {
      ...rule,
      nextOccurrenceOn: nextOccurrenceOn(rule),
      status: rule.archivedAt === null ? "active" : "archived",
    };
  }

  /** The five `expense/*Rule` procedures. */
  private handleRule(procedure: string, input: Record<string, unknown>) {
    if (procedure === "expense/listRules") {
      this.generateDue();
      return this.ok({
        rules: this.rules
          .map((rule) => this.ruleView(rule))
          .filter(
            (r) =>
              input.status === "all" || r.status === (input.status ?? "active")
          ),
      });
    }
    if (procedure === "expense/createRule") {
      const cat = this.categories.find((c) => c.id === input.categoryId);
      if (!cat) {
        return this.fail("NOT_FOUND", 404);
      }
      this.next += 1;
      const created: FakeRule = {
        amount: Number(input.amount).toFixed(2),
        archivedAt: null,
        categoryGroup: cat.groupKey,
        categoryId: cat.id,
        categoryName: cat.name,
        createdAt: NOW,
        description: String(input.description),
        endsOn: (input.endsOn as string | null | undefined) ?? null,
        frequency: input.frequency as FakeRule["frequency"],
        generatedCount: 0,
        id: uuid(this.next),
        organizationId: ORGANIZATION,
        payee: (input.payee as string | null | undefined) ?? null,
        startsOn: String(input.startsOn),
        updatedAt: NOW,
        version: 1,
      };
      this.rules.push(created);
      // the real server launches what is overdue before it answers
      this.generateDue();
      return this.ok(this.ruleView(created));
    }
    const found = this.rules.find((r) => r.id === input.id);
    if (!found) {
      return this.fail("NOT_FOUND", 404);
    }
    if (found.version !== input.expectedVersion) {
      return this.fail("CONFLICT", 409);
    }
    if (procedure === "expense/updateRule") {
      const cat = this.categories.find((c) => c.id === input.categoryId);
      if (!cat) {
        return this.fail("NOT_FOUND", 404);
      }
      found.amount = Number(input.amount).toFixed(2);
      found.categoryGroup = cat.groupKey;
      found.categoryId = cat.id;
      found.categoryName = cat.name;
      found.description = String(input.description);
      found.endsOn = (input.endsOn as string | null | undefined) ?? null;
      found.payee = (input.payee as string | null | undefined) ?? null;
    } else if (procedure === "expense/archiveRule") {
      found.archivedAt = NOW;
    } else {
      // resuming skips the periods that passed while the rule was paused
      found.archivedAt = null;
      let count = found.generatedCount;
      while (occurrenceDate(found, count) <= TODAY) {
        count += 1;
      }
      found.generatedCount = count;
    }
    found.version += 1;
    return this.ok({ changed: true, rule: this.ruleView(found) });
  }

  private fail(code: string, status: number) {
    return {
      body: {
        json: { code, data: {}, defined: false, message: code, status },
        meta: [],
      },
      status,
    };
  }

  private expenseOf(id: string) {
    return this.expenses.find((expense) => expense.id === id);
  }

  // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: a stand-in server, one case per procedure
  handle(procedure: string, input: Record<string, unknown>) {
    this.calls.push(procedure);
    switch (procedure) {
      case "expense/listCategories":
        return this.ok({
          categories: this.categories.filter(
            (c) =>
              input.status === "all" || c.status === (input.status ?? "active")
          ),
        });
      case "expense/createCategory": {
        const name = String(input.name).trim();
        if (
          this.categories.some(
            (c) => c.name.toLowerCase() === name.toLowerCase()
          )
        ) {
          return this.fail("CONFLICT", 409);
        }
        this.next += 1;
        const created = category(this.next, String(input.group), name);
        this.categories.push(created);
        return this.ok(created);
      }
      case "expense/archiveCategory":
      case "expense/restoreCategory":
      case "expense/renameCategory": {
        const found = this.categories.find((c) => c.id === input.id);
        if (!found) {
          return this.fail("NOT_FOUND", 404);
        }
        if (found.version !== input.expectedVersion) {
          return this.fail("CONFLICT", 409);
        }
        if (procedure === "expense/renameCategory") {
          found.name = String(input.name);
        } else {
          const archive = procedure === "expense/archiveCategory";
          found.archivedAt = archive ? NOW : null;
          found.status = archive ? "archived" : "active";
        }
        found.version += 1;
        return this.ok({ category: found, changed: true });
      }
      case "expense/list": {
        this.generateDue();
        const rows = this.expenses
          .filter(
            (e) =>
              (input.status ?? "active") === "all" ||
              e.status === (input.status ?? "active")
          )
          .filter((e) => !input.from || e.competenceOn >= String(input.from))
          .filter((e) => !input.to || e.competenceOn <= String(input.to))
          .filter((e) => !input.categoryId || e.categoryId === input.categoryId)
          .sort((a, b) => b.competenceOn.localeCompare(a.competenceOn));
        const cents = rows.reduce(
          (sum, e) => sum + Math.round(Number(e.amount) * 100),
          0
        );
        const limit = Number(input.limit ?? 100);
        const perCategory = new Map<string, { count: number; cents: number }>();
        for (const e of rows) {
          const line = perCategory.get(e.categoryId) ?? { cents: 0, count: 0 };
          line.cents += Math.round(Number(e.amount) * 100);
          line.count += 1;
          perCategory.set(e.categoryId, line);
        }
        return this.ok({
          count: rows.length,
          expenses: rows.slice(0, limit),
          nextCursor: rows.length > limit ? "more" : null,
          total: (cents / 100).toFixed(2),
          ...(this.splitByCategory
            ? {
                totalsByCategory: [...perCategory].map(
                  ([categoryId, line]) => ({
                    categoryId,
                    count: line.count,
                    total: (line.cents / 100).toFixed(2),
                  })
                ),
              }
            : {}),
        });
      }
      case "expense/create": {
        const cat = this.categories.find((c) => c.id === input.categoryId);
        if (!cat) {
          return this.fail("NOT_FOUND", 404);
        }
        this.next += 1;
        const created: FakeExpense = {
          amount: Number(input.amount).toFixed(2),
          categoryGroup: cat.groupKey,
          categoryId: cat.id,
          categoryName: cat.name,
          competenceOn: String(input.competenceOn),
          createdAt: NOW,
          description: String(input.description),
          id: uuid(this.next),
          organizationId: ORGANIZATION,
          payee: (input.payee as string | null | undefined) ?? null,
          recurringRuleId: null,
          saleId: null,
          status: "active",
          updatedAt: NOW,
          version: 1,
          voidedAt: null,
        };
        this.expenses.push(created);
        return this.ok(created);
      }
      case "expense/update":
      case "expense/void":
      case "expense/restore": {
        const found = this.expenseOf(String(input.id));
        if (!found) {
          return this.fail("NOT_FOUND", 404);
        }
        if (found.version !== input.expectedVersion) {
          return this.fail("CONFLICT", 409);
        }
        if (procedure === "expense/update") {
          found.amount = Number(input.amount).toFixed(2);
          found.description = String(input.description);
          if (typeof input.competenceOn === "string") {
            found.competenceOn = input.competenceOn;
          }
        } else {
          const voiding = procedure === "expense/void";
          found.status = voiding ? "voided" : "active";
          found.voidedAt = voiding ? NOW : null;
        }
        found.version += 1;
        return this.ok({ changed: true, expense: found });
      }
      case "expense/listRules":
      case "expense/createRule":
      case "expense/updateRule":
      case "expense/archiveRule":
      case "expense/restoreRule":
        return this.handleRule(procedure, input);
      default:
        return this.fail("NOT_FOUND", 404);
    }
  }

  private ok(output: unknown) {
    return { body: { json: output, meta: [] }, status: 200 };
  }
}

async function installServer(page: Page, server: FakeExpenseServer) {
  await page.route("**/rpc/**", async (route: Route) => {
    const url = new URL(route.request().url());
    const procedure = url.pathname.replace(rpcPrefix, "");
    const body = route.request().postDataJSON() as {
      json?: Record<string, unknown>;
    } | null;
    if (procedure === "expense/list") {
      await server.listGate;
    }
    if (procedure === "expense/listCategories") {
      await server.categoriesGate;
    }
    const answer = server.handle(procedure, body?.json ?? {});
    await route.fulfill({
      body: JSON.stringify(answer.body),
      contentType: "application/json",
      headers: { ...WORKER_MARK },
      status: answer.status,
    });
  });
}

async function openExpenses(
  page: Page,
  server: FakeExpenseServer,
  /** Routes that answer before the fake server (the last route registered is the first asked). */
  before?: (page: Page) => Promise<unknown>
) {
  await installServer(page, server);
  await serveLabWorker(page);
  await before?.(page);
  await page.goto("/offline-screens-lab?screen=expenses");
  await page.getByLabel("Usuário").fill(`user-${crypto.randomUUID()}`);
  await page.getByRole("button", { exact: true, name: "Iniciar" }).click();
  await expect(
    page.getByRole("heading", { exact: true, name: "Despesas" })
  ).toBeVisible({ timeout: 20_000 });
}

const voidExpense = async (page: Page, description: string) => {
  await page
    .getByRole("button", { name: `Mais ações para ${description}` })
    .click();
  await page
    .getByRole("menuitem", { name: `Anular despesa ${description}` })
    .click();
};

const row = (page: Page, text: string) =>
  page.locator("[data-expense-id]").filter({ hasText: text }).first();

/** Picks an option of a Base UI select: its list opens in a portal, on the page. */
async function choose(
  page: Page,
  scope: Page | Locator,
  label: string,
  option: string
) {
  await scope.getByRole("combobox", { exact: true, name: label }).click();
  await page.getByRole("option", { exact: true, name: option }).click();
  await expect(page.getByRole("listbox")).toHaveCount(0);
}

const FILTER_BAR = "Filtrar despesas";
const filterBar = (page: Page) =>
  page.getByRole("search", { exact: true, name: FILTER_BAR });
const FILTER_BUTTON_NAME = /^Filtrar( despesas)?$/;
// the name is "Filtrar" from 760 px and "Filtrar despesas" (icon only) below it
const filterButton = (page: Page) =>
  filterBar(page).getByRole("button", { name: FILTER_BUTTON_NAME });
const statusSegmented = (page: Page) =>
  page.getByRole("tablist", { exact: true, name: "Situação" });
// by `aria-label`, not by role: under the form Dialog of a phone the page behind is `aria-hidden`
const filterPill = (page: Page, field: string) =>
  page.locator(
    `search[aria-label="${FILTER_BAR}"] button[aria-label^="${field}: "]`
  );
const startsWith = (text: string) => new RegExp(`^${text}`);

/** Chooses a field in the "Filtrar" menu and the option in its editor (the Popover applies at once, the phone's Dialog at "Aplicar"). */
async function addFilter(page: Page, field: string, option: string) {
  await filterButton(page).click();
  await page
    .getByRole("menu", { name: "Filtrar por" })
    .getByRole("menuitem", { name: startsWith(field) })
    .click();
  const editor = page.getByRole("dialog", { name: field });
  await expect(editor).toBeVisible();
  await editor.getByRole("button", { exact: true, name: option }).click();
  const apply = editor.getByRole("button", { exact: true, name: "Aplicar" });
  if ((await apply.count()) > 0) {
    await apply.click();
  }
  await expect(editor).toHaveCount(0);
}

/** The segmented "Ativas | Anuladas" of the month's line: one touch swaps the list and opens the tab of the one on screen. */
async function showStatus(page: Page, status: "Anuladas" | "Ativas") {
  const option = statusSegmented(page).getByRole("tab", {
    exact: true,
    name: status,
  });
  await option.click();
  await expect(option).toHaveAttribute("aria-selected", "true");
}

/** The category of the list: the pill of Categoria. */
const filterCategory = (page: Page, name: string) =>
  addFilter(page, "Categoria", name);

const EMPTY_WITH_FILTERS = "Nenhuma despesa encontrada com estes filtros.";
const EMPTY_VOIDED = "Nenhuma despesa anulada neste período.";

/** The "Nova despesa" of the title line: it is always there, and the only one on the screen. */
const newExpenseButton = (page: Page) =>
  page
    .getByRole("button", { exact: true, name: "Nova despesa" })
    .and(page.locator("[data-expense-new]"));
const expenseForm = (page: Page) =>
  page.getByRole("dialog", { exact: true, name: "Nova despesa" });

/** "Nova despesa" at the top of Lançamentos opens the form in its dialog. */
async function openNewExpense(page: Page) {
  await newExpenseButton(page).click();
  await expect(expenseForm(page)).toBeVisible();
}

/** Fills the form of a new expense, opening its dialog when it is not open yet. */
async function fillExpense(
  page: Page,
  values: { amount: string; description: string; category: string }
) {
  if (!(await expenseForm(page).isVisible())) {
    await openNewExpense(page);
  }
  await page.getByLabel("Valor", { exact: true }).fill(values.amount);
  await choose(page, expenseForm(page), "Categoria", values.category);
  await page.getByLabel("Descrição").fill(values.description);
}

/** Runs the clock and then sends one call of its own: it reaches the route after any resend the run let go. */
async function runClockFor(page: Page, milliseconds: number) {
  await page.clock.runFor(milliseconds);
  await page.evaluate(() => fetch("/rpc/settle").catch(() => undefined));
}

test("registra uma despesa com valor em formato brasileiro e a soma do período aparece", async ({
  page,
}) => {
  const server = new FakeExpenseServer();
  await openExpenses(page, server);

  await fillExpense(page, {
    amount: "1.500,50",
    category: "Aluguel",
    description: "Aluguel de outubro",
  });
  await page.getByRole("button", { name: "Registrar despesa" }).click();

  await expect(page.getByText("Despesa registrada.")).toBeVisible();
  await expect(row(page, "Aluguel de outubro")).toContainText("R$ 1.500,50");
  expect(server.expenses[0]?.amount).toBe("1500.50");
  await expect(page.getByText("Total do período").locator("..")).toContainText(
    "1.500,50"
  );
});

test("o total do período e o valor de cada despesa da lista são Geist Mono", async ({
  page,
}) => {
  const server = new FakeExpenseServer();
  await openExpenses(page, server);
  await fillExpense(page, {
    amount: "1.500,50",
    category: "Aluguel",
    description: "Aluguel de outubro",
  });
  await page.getByRole("button", { name: "Registrar despesa" }).click();
  await expect(page.getByText("Despesa registrada.")).toBeVisible();
  const total = page.getByText("Total do período").locator("..");
  await expect(total).toContainText("1.500,50");
  await expectMono(total.locator("[data-money]"), "o total do período");
  await expectMono(
    row(page, "Aluguel de outubro").locator("[data-money]"),
    "o valor da despesa na lista"
  );
});

test("registrar com o 503 server_busy diz que pode ter sido salva, não repete sozinho e não oferece tentar novamente", async ({
  page,
}) => {
  await page.clock.install();
  const server = new FakeExpenseServer();
  let created = 0;
  await openExpenses(page, server, (target) =>
    target.route("**/rpc/expense/create", (route) => {
      created += 1;
      return route.fulfill({
        body: JSON.stringify({
          json: {
            code: "SERVICE_UNAVAILABLE",
            data: { reason: "server_busy" },
            defined: false,
            message: "Unavailable",
            status: 503,
          },
        }),
        contentType: "application/json",
        headers: { ...WORKER_MARK },
        status: 503,
      });
    })
  );

  await fillExpense(page, {
    amount: "80",
    category: "Aluguel",
    description: "Conta de luz",
  });
  await page.getByRole("button", { name: "Registrar despesa" }).click();

  const alert = page.getByRole("alert");
  await expect(alert).toContainText(
    "A alteração não foi confirmada. Pode ter sido salva: confira antes de repetir."
  );
  await expect(alert).not.toContainText("Tente novamente");
  await expect(
    page.getByRole("button", { name: "Tentar novamente" })
  ).toHaveCount(0);
  await expect(page.getByText("salva neste aparelho")).toHaveCount(0);
  // a write is never sent again by itself (the reads try twice more at ~1.5 s and ~4 s)
  await runClockFor(page, 6000);
  expect(created).toBe(1);
  expect(server.expenses).toHaveLength(0);
  await expect(page.getByLabel("Descrição")).toHaveValue("Conta de luz");
});

for (const viewport of FORM_VIEWPORTS) {
  test(`a data de competência, a ${viewport.name} px: abre em hoje, escolhe um dia e o servidor recebe esse dia`, async ({
    page,
  }) => {
    await page.clock.setFixedTime(new Date(NOW));
    await page.setViewportSize(viewport);
    const server = new FakeExpenseServer();
    await openExpenses(page, server);
    await openNewExpense(page);

    await expect(
      datePickerButton(page, "Data da despesa")
    ).toHaveAccessibleName(`Data da despesa, ${TODAY_BR}`);
    await pickDate(page, "Data da despesa", "2026-10-03");
    await expect(
      datePickerButton(page, "Data da despesa")
    ).toHaveAccessibleName("Data da despesa, 03/10/2026");

    // "Hoje" in the footer of the calendar goes back to the store's day
    const popup = await openDatePicker(page, "Data da despesa");
    await popup.getByRole("button", { exact: true, name: "Hoje" }).click();
    await expect(popup).toBeHidden();
    await expect(
      datePickerButton(page, "Data da despesa")
    ).toHaveAccessibleName(`Data da despesa, ${TODAY_BR}`);

    await pickDate(page, "Data da despesa", "2026-10-03");
    await fillExpense(page, {
      amount: "80",
      category: "Aluguel",
      description: "Conta de luz",
    });
    await page.getByRole("button", { name: "Registrar despesa" }).click();
    await expect(page.getByText("Despesa registrada.")).toBeVisible();
    expect(server.expenses[0]?.competenceOn).toBe("2026-10-03");
  });
}

test("a data de competência a 360×600: 'Hoje' fica à vista sem rolar e tocar nele escolhe hoje", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date(NOW));
  await page.setViewportSize({ height: 600, width: 360 });
  const server = new FakeExpenseServer();
  await openExpenses(page, server);
  await openNewExpense(page);
  await pickDate(page, "Data da despesa", "2026-10-03");

  // the field sits low in the form: little room is left for the popover
  await datePickerButton(page, "Data da despesa").evaluate((button) =>
    button.scrollIntoView({ block: "end" })
  );
  const popup = await openDatePicker(page, "Data da despesa");
  const today = popup.getByRole("button", { exact: true, name: "Hoje" });
  // the popover is placed first and flipped and clamped a frame later: poll until it has settled
  await expect
    .poll(async () => {
      const box = await popup.boundingBox();
      return box && box.y >= 0 && box.y + box.height <= 600;
    })
    .toBe(true);
  // "Hoje" is whole in the view with no scrolling: the popover itself does not scroll
  await expect(today).toBeInViewport({ ratio: 1 });
  // and the month is not scrolled away: the footer sits below it, in its own band
  const month = popup.locator("[data-date-month]");
  await expect
    .poll(async () => {
      const [monthBox, todayBox] = await Promise.all([
        month.boundingBox(),
        today.boundingBox(),
      ]);
      return (
        monthBox !== null &&
        todayBox !== null &&
        todayBox.y >= monthBox.y + monthBox.height
      );
    })
    .toBe(true);

  await today.click();
  await expect(popup).toBeHidden();
  await expect(datePickerButton(page, "Data da despesa")).toHaveAccessibleName(
    `Data da despesa, ${TODAY_BR}`
  );
});

// the popover is placed on a multiple of a device pixel: a scale such as 2.75 (the phone profile) makes that a repeating
// fraction of a CSS pixel and the intersection ratio of a button wholly in the window reads 0.9999996; a scale of 2 is exact
test.describe("com pouca altura, em escala 2", () => {
  test.use({ deviceScaleFactor: 2 });

  test("a data de competência com pouca altura (celular deitado): o mês rola dentro do popover e 'Hoje' continua à vista", async ({
    page,
  }) => {
    await page.clock.setFixedTime(new Date(NOW));
    await page.setViewportSize({ height: 300, width: 360 });
    const server = new FakeExpenseServer();
    await openExpenses(page, server);
    await openNewExpense(page);
    await datePickerButton(page, "Data da despesa").evaluate((button) =>
      button.scrollIntoView({ block: "center" })
    );
    const popup = await openDatePicker(page, "Data da despesa");
    await expect
      .poll(async () => {
        const box = await popup.boundingBox();
        return box && box.y >= 0 && box.y + box.height <= 300;
      })
      .toBe(true);
    // less room than the month needs: the month gives way, the footer stays
    await expect
      .poll(() =>
        popup
          .locator("[data-date-month]")
          .evaluate((element) => element.scrollHeight > element.clientHeight)
      )
      .toBe(true);
    await expect(
      popup.getByRole("button", { exact: true, name: "Hoje" })
    ).toBeInViewport({ ratio: 1 });
  });
});

test("o calendário da data de competência: o teclado abre, as setas andam, Enter escolhe e o foco volta ao botão", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date(NOW));
  const server = new FakeExpenseServer();
  await openExpenses(page, server);
  await openNewExpense(page);

  await datePickerButton(page, "Data da despesa").focus();
  await page.keyboard.press("Enter");
  const popup = page.getByRole("dialog", { name: "Data da despesa" });
  await expect(popup.getByRole("grid").first()).toBeVisible();
  // the focus is on the chosen day (today), and the arrows walk the days
  await expect(popup.locator(`button[data-day="${TODAY}"]`)).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Enter");
  await expect(popup).toBeHidden();
  await expect(datePickerButton(page, "Data da despesa")).toBeFocused();
  await expect(datePickerButton(page, "Data da despesa")).toHaveAccessibleName(
    "Data da despesa, 13/10/2026"
  );
});

test("a competência além de um ano à frente é recusada no campo da data e não vai ao servidor; no último dia da janela, salva", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date(NOW));
  const server = new FakeExpenseServer();
  await openExpenses(page, server);
  await fillExpense(page, {
    amount: "80",
    category: "Aluguel",
    description: "Conta de luz",
  });
  expect(
    MAX_EXPENSE_COMPETENCE_DAYS_AHEAD,
    "a janela da competência à frente mudou: mude este teste e a regra do domínio juntos (docs/business-rules)"
  ).toBe(366);
  const lastDay = daysAfterToday(MAX_EXPENSE_COMPETENCE_DAYS_AHEAD);
  const beyond = daysAfterToday(MAX_EXPENSE_COMPETENCE_DAYS_AHEAD + 1);
  const callsBefore = server.calls.length;

  await pickDate(page, COMPETENCE_LABEL, beyond);
  await page.getByRole("button", { name: "Registrar despesa" }).click();

  const field = datePickerButton(page, COMPETENCE_LABEL);
  await expect(field).toHaveAttribute("aria-invalid", "true");
  const describedBy = (await field.getAttribute("aria-describedby")) ?? "";
  const message = page
    .locator(
      describedBy
        .split(" ")
        .map((id) => `[id="${id}"]`)
        .join(",")
    )
    .filter({ hasText: COMPETENCE_TOO_FAR_AHEAD });
  await expect(message).toBeVisible();
  await expect(
    page.getByText(COMPETENCE_TOO_FAR_AHEAD),
    "a frase da competência tem de aparecer uma só vez na página, no campo da data; se ela passou a aparecer em outro lugar de propósito (resumo de erros, aviso), aponte aqui o ponto novo e conte-o à parte"
  ).toHaveCount(1);
  expect(server.calls.slice(callsBefore)).not.toContain("expense/create");
  expect(server.expenses).toHaveLength(0);

  await pickDate(page, COMPETENCE_LABEL, lastDay);
  await expect(field).not.toHaveAttribute("aria-invalid", "true");
  await expect(message).toHaveCount(0);
  // counts the whole page: a copy of the phrase outside the field's describedby ids would not be caught by `message`
  await expect(
    page.getByText(COMPETENCE_TOO_FAR_AHEAD),
    "a frase da competência continua na página depois de a data voltar à janela: ela sobrou em algum ponto fora do campo, apague-a de lá (ou, se é de propósito, conte esse ponto à parte)"
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Registrar despesa" }).click();
  await expect(page.getByText("Despesa registrada.")).toBeVisible();
  expect(server.expenses[0]?.competenceOn).toBe(lastDay);
});

test("um valor inválido é recusado na tela, sem chamar o servidor", async ({
  page,
}) => {
  const server = new FakeExpenseServer();
  await openExpenses(page, server);
  const callsBefore = server.calls.length;

  await fillExpense(page, {
    amount: "10,505",
    category: "Marketing",
    description: "Anúncio",
  });
  await page.getByRole("button", { name: "Registrar despesa" }).click();

  await expect(page.locator("#expense-amount-error")).toBeVisible();
  expect(server.calls.slice(callsBefore)).not.toContain("expense/create");
  expect(server.expenses).toHaveLength(0);
});

test("a barra 'Filtrar despesas': abre em Ativas, Anuladas está a um toque no segmentado, sem pílula, e a contagem diz quantas", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date(NOW));
  const server = new FakeExpenseServer();
  seedExpense(server, 1, "10.00");
  seedExpense(server, 2, "20.00");
  seedExpense(server, 3, "30.00");
  const [, , voided] = server.expenses;
  if (voided === undefined) {
    throw new Error("despesa do teste");
  }
  voided.status = "voided";
  voided.voidedAt = NOW;
  await openExpenses(page, server);

  await expect(filterBar(page)).toBeVisible();
  await expect(filterButton(page)).toBeVisible();
  await expect(page.locator("[data-slot='filter-pill']")).toHaveCount(0);
  await expect(page.locator("[data-expense-id]")).toHaveCount(2);
  await expect(
    statusSegmented(page).getByRole("tab", { exact: true, name: "Ativas" })
  ).toHaveAttribute("aria-selected", "true");
  await expect(
    statusSegmented(page).getByRole("tab", {
      exact: true,
      name: "Anuladas",
    })
  ).toHaveAttribute("aria-selected", "false");
  const summary = page
    .getByRole("status")
    .filter({ hasText: "Total do período" });
  const count = page.locator("[data-list-count]");
  await expect(count).toHaveText("2 despesas");
  await expect(summary).not.toContainText("anuladas");

  await showStatus(page, "Anuladas");
  await expect(page.locator("[data-slot='filter-pill']")).toHaveCount(0);
  await expect(page.locator("[data-expense-id]")).toHaveCount(1);
  await expect(count).toHaveText("1 despesa");
  await expect(summary).toContainText("Total do período (anuladas)");

  await showStatus(page, "Ativas");
  await expect(page.locator("[data-slot='filter-pill']")).toHaveCount(0);
  await expect(page.locator("[data-expense-id]")).toHaveCount(2);
});

test("o menu Filtrar lista só a Categoria: a Situação não é regra da barra", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date(NOW));
  await openExpenses(page, new FakeExpenseServer());

  await filterButton(page).click();
  const menu = page.getByRole("menu", { name: "Filtrar por" });
  await expect(menu.getByRole("menuitem")).toHaveCount(1);
  await expect(
    menu.getByRole("menuitem", { name: startsWith("Categoria") })
  ).toBeVisible();
  await expect(
    menu.getByRole("menuitem", { name: startsWith("Situação") })
  ).toHaveCount(0);
});

test("o filtro da barra sobrevive à troca de segmento, e fechar o editor devolve o foco à pílula", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date(NOW));
  const server = new FakeExpenseServer();
  seedExpense(server, 1, "10.00");
  await openExpenses(page, server);

  await showStatus(page, "Anuladas");
  await filterCategory(page, "Marketing");
  await expect(filterPill(page, "Categoria")).toBeVisible();
  await page.getByRole("tab", { name: "Recorrentes" }).click();
  await page.getByRole("tab", { name: "Lançamentos" }).click();
  await expect(
    statusSegmented(page).getByRole("tab", {
      exact: true,
      name: "Anuladas",
    })
  ).toHaveAttribute("aria-selected", "true");
  await expect(filterPill(page, "Categoria")).toBeVisible();
  await expect(page.getByText(EMPTY_WITH_FILTERS)).toBeVisible();

  await filterPill(page, "Categoria").click();
  const editor = page.getByRole("dialog", { name: "Categoria" });
  await expect(editor).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(editor).toHaveCount(0);
  await expect(filterPill(page, "Categoria")).toBeFocused();
});

test("o vazio com categoria diz 'Nenhuma despesa encontrada com estes filtros.' e 'Limpar filtros' tira a pílula e mantém a situação", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date(NOW));
  const server = new FakeExpenseServer();
  seedExpense(server, 1, "10.00");
  await openExpenses(page, server);
  await expect(page.getByText("Nenhuma despesa neste período.")).toHaveCount(0);

  await filterCategory(page, "Marketing");
  const empty = page
    .getByRole("status")
    .filter({ hasText: EMPTY_WITH_FILTERS });
  await expect(empty).toBeVisible();
  await expect(page.locator("[data-empty-state]")).toHaveCount(0);
  await expect(
    page.getByRole("button", { exact: true, name: "Nova despesa" })
  ).toHaveCount(1);
  await expect(
    page.locator("[data-list-block-notice]").getByRole("button")
  ).toHaveCount(1);

  await page.getByRole("button", { name: "Limpar filtros" }).click();
  await expect(page.locator("[data-slot='filter-pill']")).toHaveCount(0);
  await expect(page.locator("[data-expense-id]")).toHaveCount(1);
  await expect(filterButton(page)).toBeFocused();
  await expect(
    statusSegmented(page).getByRole("tab", { exact: true, name: "Ativas" })
  ).toHaveAttribute("aria-selected", "true");
});

test("anular tira a despesa do período, aparece em Anuladas e pode ser reativada", async ({
  page,
}) => {
  const server = new FakeExpenseServer();
  await openExpenses(page, server);
  await fillExpense(page, {
    amount: "80",
    category: "Marketing",
    description: "Panfletos",
  });
  await page.getByRole("button", { name: "Registrar despesa" }).click();
  await expect(row(page, "Panfletos")).toBeVisible();

  await voidExpense(page, "Panfletos");
  await expect(row(page, "Panfletos")).toHaveCount(0);

  await showStatus(page, "Anuladas");
  await expect(row(page, "Panfletos")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Editar despesa Panfletos" })
  ).toHaveCount(0);

  await page
    .getByRole("button", { name: "Reativar despesa Panfletos" })
    .click();
  await showStatus(page, "Ativas");
  await expect(row(page, "Panfletos")).toBeVisible();
});

test("anular avisa com o nome da despesa e Desfazer a devolve ao período", async ({
  page,
}) => {
  const server = new FakeExpenseServer();
  await openExpenses(page, server);
  await fillExpense(page, {
    amount: "80",
    category: "Marketing",
    description: "Cartazes",
  });
  await page.getByRole("button", { name: "Registrar despesa" }).click();
  await expect(row(page, "Cartazes")).toBeVisible();

  await voidExpense(page, "Cartazes");
  await expect(row(page, "Cartazes")).toHaveCount(0);
  const notice = page
    .getByRole("status")
    .filter({ hasText: "Despesa “Cartazes” anulada." });
  await expect(notice).toBeVisible();
  // the pressed button left with its row: the focus is on the notice, not on the page
  await expect(notice).toBeFocused();

  await notice.getByRole("button", { name: "Desfazer" }).click();
  await expect(row(page, "Cartazes")).toBeVisible();
  await expect(page.getByText("Despesa reativada.")).toBeVisible();
  // the notice of the restore has nothing left to undo
  await expect(page.getByRole("button", { name: "Desfazer" })).toHaveCount(0);
  expect(server.expenses.map((stored) => stored.status)).toEqual(["active"]);
});

test("editar sobre uma versão antiga mostra o conflito e recarrega", async ({
  page,
}) => {
  const server = new FakeExpenseServer();
  await openExpenses(page, server);
  await fillExpense(page, {
    amount: "50",
    category: "Marketing",
    description: "Brindes",
  });
  await page.getByRole("button", { name: "Registrar despesa" }).click();
  await expect(row(page, "Brindes")).toBeVisible();

  await openExpenseEdit(page, "Brindes");
  // another device changed it meanwhile
  const [stored] = server.expenses;
  if (stored) {
    stored.version += 1;
    stored.amount = "75.00";
  }
  await page.getByLabel("Valor", { exact: true }).fill("60");
  await page.getByRole("button", { name: "Salvar alterações" }).click();

  await expect(page.getByRole("alert").first()).toBeVisible();
  await expect(row(page, "Brindes")).toContainText("R$ 75,00");
});

test("uma categoria com nome já usado é recusada com a mensagem da tela", async ({
  page,
}) => {
  const server = new FakeExpenseServer();
  await openExpenses(page, server);

  await page.getByRole("tab", { name: "Categorias" }).click();
  await page
    .getByRole("button", { exact: true, name: "Nova categoria" })
    .click();
  const form = page.getByRole("dialog", { name: "Nova categoria" });
  await form.getByLabel("Nome da categoria").fill("aluguel");
  await form.getByRole("button", { name: "Adicionar categoria" }).click();

  // the refusal is said inside the dialog, which stays open with what was typed
  await expect(
    form.getByText("Já existe uma categoria com esse nome")
  ).toBeVisible();
  await expect(form.getByLabel("Nome da categoria")).toHaveValue("aluguel");
});

const rulesPanel = (page: Page) =>
  page.getByRole("tabpanel", { name: "Recorrentes" });
const listedExpense = (page: Page, text: string) =>
  page
    .getByRole("region", { name: "Despesas do período" })
    .locator("[data-expense-id]")
    .filter({ hasText: text });

/** The action of a recurring rule that lives in its "…" menu ("Pausar" or "Retomar"). */
async function chooseRuleItem(page: Page, description: string, item: string) {
  await rulesPanel(page)
    .getByRole("button", { name: `Mais ações para ${description}` })
    .click();
  await page
    .getByRole("menuitem", {
      name: `${item} despesa recorrente ${description}`,
    })
    .click();
}

async function openRulesPanel(page: Page) {
  await page.getByRole("tab", { name: "Recorrentes" }).click();
}

async function openLaunches(page: Page) {
  await page.getByRole("tab", { name: "Lançamentos" }).click();
}

/** Creates a monthly rule that started three months before today. */
async function createMonthlyRule(page: Page, description: string) {
  const panel = rulesPanel(page);
  await panel.getByRole("button", { name: "Nova despesa recorrente" }).click();
  // the form is a dialog, outside the panel
  const form = page.getByRole("dialog", { name: "Nova despesa recorrente" });
  await form
    .getByLabel("Valor de cada ocorrência", { exact: true })
    .fill("1.200");
  await choose(page, form, "Categoria", "Aluguel");
  await choose(page, form, "Frequência", "Todo mês");
  await pickDate(form, "Começa em", "2026-07-14");
  await form.getByLabel("Descrição").fill(description);
  await form.getByRole("button", { name: "Criar despesa recorrente" }).click();
  await expect(
    panel.getByText("Recorrente criada. 4 despesas lançadas.")
  ).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

test("uma despesa recorrente criada no passado lança a ocorrência do mês e mostra a próxima", async ({
  page,
}) => {
  // the screen reads today's date from the browser: keep it equal to the fake server's
  await page.clock.setFixedTime(new Date(NOW));
  const server = new FakeExpenseServer();
  await openExpenses(page, server);
  await openRulesPanel(page);

  await createMonthlyRule(page, "Assinatura do sistema");

  // everything missed was generated at once: July to October
  expect(server.expenses).toHaveLength(4);
  expect(server.expenses.every((e) => e.recurringRuleId !== null)).toBe(true);
  const rule = rulesPanel(page).locator("[data-rule-id]").filter({
    hasText: "Assinatura do sistema",
  });
  await expect(rule).toContainText("Todo mês · Aluguel · Próxima: 14/11/2026");

  await openLaunches(page);
  const occurrence = listedExpense(page, "Assinatura do sistema");
  await expect(occurrence).toHaveCount(1);
  await expect(occurrence).toContainText("R$ 1.200,00");
  await expect(occurrence).toContainText("Aluguel · 14/10/2026");
  await expect(
    occurrence.getByText("Recorrente", { exact: true })
  ).toBeVisible();
  await expect(page.getByText("Total do período").locator("..")).toContainText(
    "1.200,00"
  );
});

/** The height of a medium control: 36 px under the phone line and 32 px from it. */
const RULE_BUTTON_HEIGHT = { 360: 36, 1280: 32 } as const;

for (const width of FORM_WIDTHS) {
  test(`o botão Nova despesa recorrente a ${width} px fica dentro do cartão e tem a altura de controle`, async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== "chromium-desktop",
      "a largura é a do teste"
    );
    await page.setViewportSize(sizeFor(width));
    await page.clock.setFixedTime(new Date(NOW));
    await openExpenses(page, new FakeExpenseServer());
    await openRulesPanel(page);
    const button = rulesPanel(page).getByRole("button", {
      exact: true,
      name: "Nova despesa recorrente",
    });
    await expect(button).toBeVisible();
    const reading = await button.evaluate((element) => {
      const box = element.getBoundingClientRect();
      const card = element
        .closest('[data-slot="card"]')
        ?.getBoundingClientRect();
      return {
        cardLeft: card?.left ?? Number.NaN,
        cardRight: card?.right ?? Number.NaN,
        height: box.height,
        left: box.left,
        right: box.right,
      };
    });
    expect(
      reading.left,
      "the button starts inside the card"
    ).toBeGreaterThanOrEqual(reading.cardLeft);
    expect(
      reading.right,
      "the button ends inside the card"
    ).toBeLessThanOrEqual(reading.cardRight);
    expect(reading.height, "the height of a control").toBe(
      RULE_BUTTON_HEIGHT[width]
    );
  });
}

for (const width of FORM_WIDTHS) {
  test(`Despesa recorrente a ${width} px: o formulário abre, cancela e salva na tela inteira do celular ou no diálogo central`, async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== "chromium-desktop",
      "a largura é a do teste"
    );
    await page.setViewportSize(sizeFor(width));
    await page.clock.setFixedTime(new Date(NOW));
    const server = new FakeExpenseServer();
    await openExpenses(page, server);
    await openRulesPanel(page);
    const openForm = rulesPanel(page).getByRole("button", {
      name: "Nova despesa recorrente",
    });
    await openForm.click();
    const dialog = page.getByRole("dialog", {
      name: "Nova despesa recorrente",
    });
    await expect(dialog).toBeVisible();
    await expect(
      dialog.getByLabel("Valor de cada ocorrência", { exact: true })
    ).toBeFocused();
    await expectFormDialogLayout(dialog, width);

    // Esc sem digitar não guarda nada, nem o que foi digitado e apagado: reabrir traz o formulário como começou
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await openForm.click();
    await expect(
      dialog.getByLabel("Valor de cada ocorrência", { exact: true })
    ).toHaveValue("");
    await dialog
      .getByLabel("Valor de cada ocorrência", { exact: true })
      .fill("7");
    await dialog
      .getByLabel("Valor de cada ocorrência", { exact: true })
      .fill("");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await openForm.click();
    await expect(
      dialog.getByLabel("Valor de cada ocorrência", { exact: true })
    ).toHaveValue("");

    await dialog
      .getByLabel("Valor de cada ocorrência", { exact: true })
      .fill("1.200");
    if (width < 760) {
      await expectKeyboardKeepsMainButton(
        page,
        dialog,
        dialog.getByRole("button", { name: "Criar despesa recorrente" })
      );
    }

    // Esc guarda o rascunho (só em memória): o formulário fecha, o foco volta e o mesmo formulário o traz de volta
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(openForm).toBeFocused();
    await openForm.click();
    await expect(
      dialog.getByLabel("Valor de cada ocorrência", { exact: true })
    ).toHaveValue("1.200");

    await dialog.getByRole("button", { exact: true, name: "Cancelar" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(openForm).toBeFocused();
    expect(server.rules).toHaveLength(0);

    // o que foi digitado não fica para a próxima vez, e salvar fecha o formulário e diz o resultado
    await openForm.click();
    await expect(
      dialog.getByLabel("Valor de cada ocorrência", { exact: true })
    ).toHaveValue("");
    await dialog
      .getByLabel("Valor de cada ocorrência", { exact: true })
      .fill("1.200");
    await choose(page, dialog, "Categoria", "Aluguel");
    await choose(page, dialog, "Frequência", "Todo mês");
    await pickDate(dialog, "Começa em", "2026-07-14");
    await dialog.getByLabel("Descrição").fill("Assinatura do sistema");
    await dialog
      .getByRole("button", { name: "Criar despesa recorrente" })
      .click();
    await expect(
      rulesPanel(page).getByText("Recorrente criada. 4 despesas lançadas.")
    ).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(server.rules).toHaveLength(1);
  });
}

for (const viewport of FORM_VIEWPORTS) {
  test(`'Termina em' da despesa recorrente, a ${viewport.name} px: não aceita dia antes do início, é opcional e Limpar o esvazia`, async ({
    page,
  }) => {
    await page.clock.setFixedTime(new Date(NOW));
    await page.setViewportSize(viewport);
    const server = new FakeExpenseServer();
    await openExpenses(page, server);
    await openRulesPanel(page);
    await rulesPanel(page)
      .getByRole("button", { name: "Nova despesa recorrente" })
      .click();
    const form = page.getByRole("dialog", { name: "Nova despesa recorrente" });

    await pickDate(form, "Começa em", "2026-10-10");
    const ends = await openDatePicker(page, "Termina em");
    // the days before the start cannot be chosen: the "ends before it starts" error cannot be made
    await expect(ends.locator('button[data-day="2026-10-09"]')).toHaveAttribute(
      "aria-disabled",
      "true"
    );
    await touchDay(ends, "2026-12-10");
    await expect(ends).toBeHidden();
    await expect(datePickerButton(form, "Termina em")).toHaveAccessibleName(
      "Termina em, 10/12/2026"
    );

    await form.getByRole("button", { name: "Limpar data de término" }).click();
    await expect(datePickerButton(form, "Termina em")).toHaveAccessibleName(
      "Termina em, Escolher data"
    );
    // the button that was cleared is gone: the focus goes to the field, not to the page
    await expect(datePickerButton(form, "Termina em")).toBeFocused();
    // the help of the field is read with it
    await expect(
      datePickerButton(form, "Termina em")
    ).toHaveAccessibleDescription("Em branco, repete sem data de término.");
    await expect(
      form.getByRole("button", { name: "Limpar data de término" })
    ).toHaveCount(0);
  });
}

test("pausar uma despesa recorrente a esconde, e retomar não lança os períodos da pausa", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date(NOW));
  const server = new FakeExpenseServer();
  await openExpenses(page, server);
  await openRulesPanel(page);
  await createMonthlyRule(page, "Assinatura do sistema");
  const panel = rulesPanel(page);
  const rule = panel.locator("[data-rule-id]").filter({
    hasText: "Assinatura do sistema",
  });

  await chooseRuleItem(page, "Assinatura do sistema", "Pausar");
  await expect(panel.getByText("Recorrente pausada.")).toBeVisible();
  await expect(rule).toHaveCount(0);

  await panel.getByRole("tab", { name: "Pausadas" }).click();
  await expect(rule.getByText("Pausada", { exact: true })).toBeVisible();
  await expect(rule).toContainText("Geração suspensa até retomar");

  await chooseRuleItem(page, "Assinatura do sistema", "Retomar");
  await expect(panel.getByText("Recorrente retomada.")).toBeVisible();
  await expect(rule).toHaveCount(0);
  await panel.getByRole("tab", { name: "Ativas" }).click();
  await expect(rule.getByText("Pausada", { exact: true })).toHaveCount(0);
  await expect(rule).toContainText("Próxima: 14/11/2026");
  // nothing new was generated by pausing and resuming
  expect(server.expenses).toHaveLength(4);
  await openLaunches(page);
  await expect(listedExpense(page, "Assinatura do sistema")).toHaveCount(1);
});

for (const viewport of FORM_VIEWPORTS) {
  test(`o seletor de mês e o Filtrar, a ${viewport.name} px: o mês tem a altura de campo, o Filtrar a de botão, e os dois dividem o centro da linha`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.clock.setFixedTime(new Date(NOW));
    await openExpenses(page, new FakeExpenseServer());

    const boxOf = async (locator: Locator) => {
      const box = await locator.boundingBox();
      expect(box).not.toBeNull();
      return {
        centre: (box?.y ?? 0) + (box?.height ?? 0) / 2,
        height: Math.round((box?.height ?? 0) * 100) / 100,
      };
    };
    const month = await boxOf(page.locator("#expense-month"));
    const filter = await boxOf(filterButton(page));
    const touch = await page.evaluate(
      (width) => matchMedia("(pointer: coarse)").matches || width < 760,
      viewport.width
    );
    expect(month.height).toBe(touch ? 44 : 32);
    expect(filter.height).toBe(touch ? 36 : 32);
    expect(Math.abs(month.centre - filter.centre)).toBeLessThanOrEqual(1);
  });
}

async function boxOrFail(locator: Locator) {
  const box = await locator.boundingBox();
  expect(box, "the element has no box").not.toBeNull();
  return box as NonNullable<typeof box>;
}

const TOUCH_AREA = 44;
const TOUCH_SLACK = 0.5;

/** Whether a tap `distance` px from the centre of the control, along each axis and at its four corners, still lands on it (its own box or its `touch-hit` area). */
function tapReaches(control: Locator, distance: number) {
  return control.evaluate((element, reach) => {
    const box = element.getBoundingClientRect();
    const middle = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    const lands = (x: number, y: number) => {
      const hit = document.elementFromPoint(x, y);
      return hit !== null && element.contains(hit);
    };
    return {
      across:
        lands(middle.x - reach, middle.y) && lands(middle.x + reach, middle.y),
      diagonal: [-1, 1].every((dx) =>
        [-1, 1].every((dy) =>
          lands(middle.x + dx * reach, middle.y + dy * reach)
        )
      ),
      down:
        lands(middle.x, middle.y - reach) && lands(middle.x, middle.y + reach),
    };
  }, distance);
}

test.describe("com toque", () => {
  test.use({ hasTouch: true, isMobile: true });

  test("a linha de uma despesa e o seletor de mês têm área de toque de 44 px: o gatilho …, o item Anular e a célula do mês", async ({
    page,
  }) => {
    await page.setViewportSize({ height: 740, width: 360 });
    await page.clock.setFixedTime(new Date(NOW));
    const server = new FakeExpenseServer();
    seedExpense(server, 1, "1500.50");
    await openExpenses(page, server);
    expect(
      await page.evaluate(() => matchMedia("(pointer: coarse)").matches)
    ).toBe(true);

    const trigger = page.getByRole("button", {
      name: "Mais ações para Despesa 1",
    });
    await trigger.scrollIntoViewIfNeeded();
    const item = page.getByRole("menuitem", {
      name: "Anular despesa Despesa 1",
    });
    const reach = await tapReaches(trigger, TOUCH_AREA / 2 - TOUCH_SLACK);
    await test.step("eixos da área de toque do gatilho", () => {
      expect(
        reach.across,
        "um toque 21,5 px ao lado do gatilho … cai fora dele"
      ).toBe(true);
      expect(
        reach.down,
        "um toque 21,5 px acima ou abaixo do gatilho … cai fora dele"
      ).toBe(true);
    });

    await test.step("canto da área de toque do gatilho", async () => {
      expect
        .soft(
          reach.diagonal,
          "um toque 21,5 px na diagonal do gatilho … (canto da área de toque) cai nele"
        )
        .toBe(true);
      const triggerBox = await boxOrFail(trigger);
      await page.touchscreen.tap(
        triggerBox.x + triggerBox.width / 2 + (TOUCH_AREA / 2 - TOUCH_SLACK),
        triggerBox.y + triggerBox.height / 2 + (TOUCH_AREA / 2 - TOUCH_SLACK)
      );
      await expect
        .soft(item, "o toque no canto da área do gatilho … abre o menu")
        .toBeVisible();
    });
    await page.keyboard.press("Escape");
    await expect(item).toBeHidden();

    await trigger.click();
    await expect(item).toBeVisible();
    const itemBox = await item.boundingBox();
    expect(itemBox?.height ?? 0).toBeGreaterThanOrEqual(
      TOUCH_AREA - TOUCH_SLACK
    );
    await page.keyboard.press("Escape");
    await expect(item).toBeHidden();

    await page.locator("#expense-month").click();
    const cell = page
      .getByRole("dialog", { name: "Mês das despesas" })
      .getByRole("button", { name: "novembro de 2026" });
    const cellBox = await cell.boundingBox();
    expect(cellBox?.height ?? 0).toBeGreaterThanOrEqual(
      TOUCH_AREA - TOUCH_SLACK
    );
    expect(cellBox?.width ?? 0).toBeGreaterThanOrEqual(
      TOUCH_AREA - TOUCH_SLACK
    );
  });
});

/** Opens the screen and records the month of every list the screen asks for. */
async function openExpensesWatchingMonths(page: Page) {
  await page.clock.setFixedTime(new Date(NOW));
  const server = new FakeExpenseServer();
  const months: string[] = [];
  await openExpenses(page, server, (target) =>
    target.route("**/rpc/expense/list", async (route) => {
      const body = route.request().postDataJSON() as {
        json?: { from?: string };
      };
      months.push(String(body.json?.from ?? "").slice(0, 7));
      await route.fallback();
    })
  );
  return months;
}

/** Opens the grid of months and touches one of the year on screen; the popover closes with the choice. */
async function chooseMonth(page: Page, name: string) {
  await page.locator("#expense-month").click();
  const popup = page.getByRole("dialog", { name: "Mês das despesas" });
  await popup.getByRole("button", { name }).click();
  await expect(popup).toBeHidden();
}

test("o seletor de mês mostra o mês por extenso, sem setas ao lado, e escolhe na grade de meses", async ({
  page,
}) => {
  const months = await openExpensesWatchingMonths(page);
  // one button in the middle with the month in words, named by the label; no native month field
  const trigger = page.locator("#expense-month");
  await expect(trigger).toHaveAccessibleName(
    "Mês das despesas, Outubro de 2026"
  );
  await expect(trigger).toHaveText("Outubro de 2026");
  await expect(page.locator('input[type="month"]')).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Mês anterior" })).toHaveCount(
    0
  );
  await expect(page.getByRole("button", { name: "Próximo mês" })).toHaveCount(
    0
  );

  await chooseMonth(page, "novembro de 2026");
  await expect(trigger).toHaveText("Novembro de 2026");
  // the total of the list follows the month
  await expect(
    page.getByText("Total do período").locator("../..")
  ).toContainText("novembro de 2026");
  await chooseMonth(page, "setembro de 2026");
  await expect(trigger).toHaveText("Setembro de 2026");

  // the grid opens on the year of the month on screen, with that month pressed
  await trigger.click();
  const popup = page.getByRole("dialog", { name: "Mês das despesas" });
  await expect(popup.getByText("2026", { exact: true })).toBeVisible();
  const grid = popup.getByRole("group", { name: "Meses de 2026" });
  await expect(grid.getByRole("button")).toHaveCount(12);
  await expect(
    grid.getByRole("button", { name: "setembro de 2026" })
  ).toHaveAttribute("aria-pressed", "true");
  await expect(
    grid.getByRole("button", { name: "outubro de 2026" })
  ).toHaveAttribute("aria-pressed", "false");

  // a month of the grid is chosen with one touch, and closes the popover
  await grid.getByRole("button", { name: "março de 2026" }).click();
  await expect(popup).toBeHidden();
  await expect(trigger).toHaveText("Março de 2026");
  await expect.poll(() => months.at(-1)).toBe("2026-03");
  await expect(trigger).toBeFocused();

  // the year has its own arrows, and a month ahead of today is chosen like any other (the list reads any month)
  await trigger.click();
  await popup.getByRole("button", { name: "Próximo ano" }).click();
  await expect(popup.getByText("2027", { exact: true })).toBeVisible();
  await popup
    .getByRole("group", { name: "Meses de 2027" })
    .getByRole("button", { name: "dezembro de 2027" })
    .click();
  await expect(trigger).toHaveText("Dezembro de 2027");
  await expect.poll(() => months.at(-1)).toBe("2027-12");
  expect(months).toEqual(
    expect.arrayContaining(["2026-10", "2026-11", "2026-09", "2026-03"])
  );

  // the grid opens on the year of the month on screen, and January of the next year is one year arrow away
  await trigger.click();
  await expect(popup.getByText("2027", { exact: true })).toBeVisible();
  await popup.getByRole("button", { name: "Próximo ano" }).click();
  await popup
    .getByRole("group", { name: "Meses de 2028" })
    .getByRole("button", { name: "janeiro de 2028" })
    .click();
  await expect(trigger).toHaveText("Janeiro de 2028");

  // "Este mês" in the footer chooses the store's current month (the clock says October 2026), closes, gives the focus back
  await trigger.click();
  await expect(popup.getByText("2028", { exact: true })).toBeVisible();
  await popup.getByRole("button", { name: "Este mês" }).click();
  await expect(popup).toBeHidden();
  await expect(trigger).toHaveText("Outubro de 2026");
  await expect.poll(() => months.at(-1)).toBe("2026-10");
  await expect(trigger).toBeFocused();
});

test("reabrir a grade de meses no meio da saída dela mostra o ano do mês na tela, não o da abertura anterior", async ({
  page,
}) => {
  await openExpensesWatchingMonths(page);
  const trigger = page.locator("#expense-month");
  const popup = page.getByRole("dialog", { name: "Mês das despesas" });

  await trigger.click();
  await popup.getByRole("button", { name: "Próximo ano" }).click();
  await expect(popup.getByText("2027", { exact: true })).toBeVisible();

  // a frame after the choice: "Este mês" takes the month back to 2026 while the cursor of this opening is in 2027, the
  // popup is still leaving and the trigger opens it again
  await page.evaluate(async () => {
    const thisMonth = [...document.querySelectorAll("button")].find(
      (button) => button.textContent === "Este mês"
    );
    thisMonth?.click();
    await new Promise(requestAnimationFrame);
    document.querySelector<HTMLElement>("#expense-month")?.click();
  });
  await expect(trigger).toHaveText("Outubro de 2026");
  await expect(popup.getByText("2026", { exact: true })).toBeVisible();
  await expect(
    popup.getByRole("group", { name: "Meses de 2026" })
  ).toBeVisible();
});

const TURN_EVE = "2026-11-01T02:50:00.000Z";

const BARRIER_MONTH = "barrier";

/**
 * Opens Despesas on the eve of the turn, counting the reads of the list. `settle` replaces a fixed wait: the page
 * runs a few turns of its message queue (where React schedules its work), then sends a marker read through the same
 * route; reads go out in order, so every read already sent, or sent by those turns, is counted when the marker
 * answers. The marker itself is not counted and does not reach the server.
 */
async function openExpensesOnTheEveOfTheTurn(page: Page) {
  await page.clock.install({ time: new Date(TURN_EVE) });
  const server = new FakeExpenseServer();
  const months: string[] = [];
  await openExpenses(page, server, (target) =>
    target.route("**/rpc/expense/list", async (route) => {
      const body = route.request().postDataJSON() as {
        json?: { from?: string };
      };
      const from = String(body.json?.from ?? "");
      if (from === BARRIER_MONTH) {
        await route.fulfill({ body: "{}", contentType: "application/json" });
        return;
      }
      months.push(from.slice(0, 7));
      await route.fallback();
    })
  );
  const settle = () =>
    page.evaluate(async (barrier) => {
      const channel = new MessageChannel();
      for (let turn = 0; turn < 3; turn += 1) {
        // biome-ignore lint/performance/noAwaitInLoops: each turn of the message queue runs after the one before
        await new Promise<void>((resolve) => {
          channel.port1.onmessage = () => resolve();
          channel.port2.postMessage(0);
        });
      }
      await fetch("/rpc/expense/list", {
        body: JSON.stringify({ json: { from: barrier } }),
        headers: { "content-type": "application/json" },
        method: "POST",
      });
    }, BARRIER_MONTH);
  return { months, settle };
}

test("na virada do dia da loja, o filtro intocado passa para o mês novo com uma única leitura da lista", async ({
  page,
}) => {
  const { months, settle } = await openExpensesOnTheEveOfTheTurn(page);
  const trigger = page.locator("#expense-month");
  await expect(trigger).toHaveText("Outubro de 2026");
  await expect.poll(() => months.at(-1)).toBe("2026-10");
  await settle();
  const reads = months.length;

  await page.clock.fastForward("11:00");
  await expect(trigger).toHaveText("Novembro de 2026");
  await expect.poll(() => months.length).toBe(reads + 1);
  expect(months.at(-1)).toBe("2026-11");

  await page.clock.fastForward("30:00");
  await page.clock.fastForward("30:00");
  await settle();
  await expect(trigger).toHaveText("Novembro de 2026");
  expect(months).toHaveLength(reads + 1);
});

test("na virada do dia da loja, o mês que a pessoa escolheu fica onde está e a lista não é lida", async ({
  page,
}) => {
  const { months, settle } = await openExpensesOnTheEveOfTheTurn(page);
  const trigger = page.locator("#expense-month");
  const popup = page.getByRole("dialog", { name: "Mês das despesas" });
  await chooseMonth(page, "setembro de 2026");
  await expect(trigger).toHaveText("Setembro de 2026");
  await chooseMonth(page, "outubro de 2026");
  await expect(trigger).toHaveText("Outubro de 2026");
  await expect.poll(() => months.at(-1)).toBe("2026-10");
  await settle();
  const reads = months.length;

  await page.clock.fastForward("11:00");
  await expect(trigger).toHaveText("Outubro de 2026");
  await page.clock.fastForward("30:00");
  await page.clock.fastForward("30:00");
  await settle();
  await expect(trigger).toHaveText("Outubro de 2026");
  expect(months).toHaveLength(reads);

  await trigger.click();
  await popup.getByRole("button", { name: "Este mês" }).click();
  await expect(trigger).toHaveText("Novembro de 2026");
  await expect.poll(() => months.at(-1)).toBe("2026-11");
});

test("fora da virada, o tempo andando não lê a lista de novo", async ({
  page,
}) => {
  const { months, settle } = await openExpensesOnTheEveOfTheTurn(page);
  await expect.poll(() => months.at(-1)).toBe("2026-10");
  await settle();
  const reads = months.length;
  await page.clock.fastForward("05:00");
  await settle();
  await expect(page.locator("#expense-month")).toHaveText("Outubro de 2026");
  expect(months).toHaveLength(reads);
});

test("a grade de meses não volta de janeiro de 2000, pelos botões nem pelo teclado, e o futuro continua livre", async ({
  page,
}) => {
  const months = await openExpensesWatchingMonths(page);
  const trigger = page.getByRole("button", { name: "Mês das despesas," });
  const popup = page.getByRole("dialog", { name: "Mês das despesas" });
  const previousYear = popup.getByRole("button", { name: "Ano anterior" });
  const month = (name: string) => popup.getByRole("button", { name });

  await trigger.click();
  await expect(previousYear).not.toHaveAttribute("aria-disabled", "true");
  for (let year = 2025; year >= 2001; year -= 1) {
    // biome-ignore lint/performance/noAwaitInLoops: one year at a time, the grid redraws between them
    await previousYear.click();
    await expect(popup.getByText(String(year), { exact: true })).toBeVisible();
  }
  await expect(previousYear).not.toHaveAttribute("aria-disabled", "true");
  await previousYear.click();
  await expect(popup.getByText("2000", { exact: true })).toBeVisible();
  // in 2000 the arrow is off, still focusable, and Enter on it does nothing
  await expect(previousYear).toHaveAttribute("aria-disabled", "true");
  await previousYear.focus();
  await page.keyboard.press("Enter");
  await expect(popup.getByText("2000", { exact: true })).toBeVisible();
  await expect(
    popup.getByRole("button", { name: "Próximo ano" })
  ).not.toHaveAttribute("aria-disabled", "true");

  // the keys stop at January 2000 too; going forward is free
  await month("outubro de 2000").focus();
  await page.keyboard.press("Home");
  await expect(month("janeiro de 2000")).toBeFocused();
  for (const key of ["ArrowLeft", "ArrowUp", "PageUp"]) {
    // biome-ignore lint/performance/noAwaitInLoops: the keys are pressed in order
    await page.keyboard.press(key);
    await expect(month("janeiro de 2000")).toBeFocused();
    await expect(popup.getByText("2000", { exact: true })).toBeVisible();
  }
  await page.keyboard.press("PageDown");
  await expect(month("janeiro de 2001")).toBeFocused();
  await page.keyboard.press("PageUp");
  await page.keyboard.press("Enter");
  await expect(popup).toBeHidden();
  await expect(trigger).toHaveText("Janeiro de 2000");
  await expect.poll(() => months.at(-1)).toBe("2000-01");
});

test("o teclado abre a grade de meses, anda por ela e escolhe o mês", async ({
  page,
}) => {
  const months = await openExpensesWatchingMonths(page);
  const trigger = page.getByRole("button", { name: "Mês das despesas," });
  const popup = page.getByRole("dialog", { name: "Mês das despesas" });
  const month = (name: string) => popup.getByRole("button", { name });

  // Enter on the button opens, and the focus goes to the month on screen
  await trigger.focus();
  await page.keyboard.press("Enter");
  await expect(month("outubro de 2026")).toBeFocused();

  // only the month with the cursor is in the tab order (the arrows move inside the grid)
  await expect(month("novembro de 2026")).toHaveAttribute("tabindex", "-1");
  await page.keyboard.press("ArrowRight");
  await expect(month("novembro de 2026")).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowUp");
  await expect(month("julho de 2026")).toBeFocused();
  await page.keyboard.press("Home");
  await expect(month("janeiro de 2026")).toBeFocused();
  await page.keyboard.press("End");
  await expect(month("dezembro de 2026")).toBeFocused();
  // past December: January of the next year (the grid changes its year, the focus follows)
  await page.keyboard.press("ArrowRight");
  await expect(
    popup.getByRole("group", { name: "Meses de 2027" })
  ).toBeVisible();
  await expect(month("janeiro de 2027")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(month("abril de 2027")).toBeFocused();
  await page.keyboard.press("PageUp");
  await expect(month("abril de 2026")).toBeFocused();

  // Enter chooses, closes and gives the focus back to the button
  await page.keyboard.press("Enter");
  await expect(popup).toBeHidden();
  await expect(trigger).toHaveText("Abril de 2026");
  await expect(trigger).toBeFocused();
  await expect.poll(() => months.at(-1)).toBe("2026-04");

  // Escape closes without changing the month
  await page.keyboard.press("Enter");
  await expect(month("abril de 2026")).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Escape");
  await expect(popup).toBeHidden();
  await expect(trigger).toHaveText("Abril de 2026");
  await expect(trigger).toBeFocused();
});

test("a lista que não pôde ser lida diz o motivo e oferece tentar novamente, nunca a lista vazia", async ({
  page,
}) => {
  const server = new FakeExpenseServer();
  const reads: { fail: boolean } = { fail: true };
  await openExpenses(page, server, (target) =>
    target.route("**/rpc/expense/list", (route) =>
      reads.fail ? route.abort("internetdisconnected") : route.fallback()
    )
  );

  const retry = page.getByRole("button", { name: "Tentar novamente" });
  // no answer with the connection there: three tries (~1.5 s and ~4 s between them) before the screen says so
  await expect(retry).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("Nenhuma despesa neste período")).toHaveCount(0);

  reads.fail = false;
  await retry.click();
  await expect(retry).toHaveCount(0);
  await expect(page.getByText("Nenhuma despesa neste período.")).toBeVisible();
});

test("o vazio do período é só a frase: o Nova despesa único é o do título, e o Esc devolve o foco a ele", async ({
  page,
}) => {
  const server = new FakeExpenseServer();
  await openExpenses(page, server);
  const empty = page
    .getByRole("status")
    .filter({ hasText: "Nenhuma despesa neste período." });
  await expect(empty).toBeVisible();
  const notice = page.locator("[data-list-block-notice]");
  await expect(notice.getByText("Toque em")).toHaveCount(0);
  expect(await axeFaults(page, "[data-list-block-notice]")).toEqual([]);
  await expect(page.locator("[data-empty-state]")).toHaveCount(0);
  const only = page.getByRole("button", { exact: true, name: "Nova despesa" });
  await expect(only).toHaveCount(1);
  await expect(notice.getByRole("button")).toHaveCount(0);
  await expect(newExpenseButton(page)).toBeVisible();
  await only.click();
  await expect(expenseForm(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(only).toBeFocused();
  await expect(only).toHaveCount(1);
});

test("o botão Nova despesa do título é o único em todas as partes e abas, e continua um só quando a lista ganha uma despesa", async ({
  page,
}) => {
  const server = new FakeExpenseServer();
  await openExpenses(page, server);
  const newButtons = page.getByRole("button", {
    exact: true,
    name: "Nova despesa",
  });
  await expect(newButtons).toHaveCount(1);
  await expect(newExpenseButton(page)).toBeVisible();
  await expect(
    page.getByRole("status").getByRole("button", { name: "Nova despesa" })
  ).toHaveCount(0);

  await page.getByRole("tab", { name: "Recorrentes" }).click();
  await expect(newButtons).toHaveCount(1);
  await expect(newExpenseButton(page)).toBeVisible();
  await page.getByRole("tab", { name: "Lançamentos" }).click();
  await expect(newButtons).toHaveCount(1);
  await expect(newExpenseButton(page)).toBeVisible();

  await showStatus(page, "Anuladas");
  await expect(page.getByText(EMPTY_VOIDED)).toBeVisible();
  await expect(newButtons).toHaveCount(1);
  await expect(newExpenseButton(page)).toBeVisible();
  await showStatus(page, "Ativas");

  await newButtons.click();
  await fillExpense(page, {
    amount: "80",
    category: "Marketing",
    description: "Panfletos",
  });
  await expenseForm(page)
    .getByRole("button", { name: "Registrar despesa" })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(row(page, "Panfletos")).toBeVisible();
  await expect(newButtons).toHaveCount(1);
  await expect(newExpenseButton(page)).toBeVisible();
});

for (const viewport of FORM_VIEWPORTS) {
  test(`Despesas a ${viewport.name} px: o título, as abas, o seletor de mês e o botão ficam no mesmo lugar (até 1 px) lendo, com despesas e vazio, inclusive ao paginar para um mês vazio e voltar`, async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== "chromium-desktop",
      "a largura é a do teste"
    );
    await page.setViewportSize(viewport);
    await page.clock.setFixedTime(new Date(NOW));
    const server = new FakeExpenseServer();
    seedExpense(server, 1, "20.00");
    let release: (() => void) | undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await openExpenses(page, server, (target) =>
      target.route("**/rpc/expense/list", async (route) => {
        await held;
        await route.fallback();
      })
    );
    const parts = {
      button: page.locator("[data-expense-new]"),
      month: page.locator("#expense-month"),
      tabs: page.getByRole("tablist", {
        name: "Lançamentos, recorrentes e categorias",
      }),
      title: page.getByRole("heading", {
        exact: true,
        level: 1,
        name: "Despesas",
      }),
    };
    const newButtons = page.getByRole("button", {
      exact: true,
      name: "Nova despesa",
    });

    await expect(
      page
        .getByRole("region", { name: "Despesas do período" })
        .getByText("Carregando…")
    ).toBeVisible();
    await expect(newButtons).toHaveCount(1);
    const reading = await placesOf(parts);

    release?.();
    await expect(row(page, "Despesa 1")).toBeVisible();
    await expect(newButtons).toHaveCount(1);
    expectSamePlaces("com despesas", reading, await placesOf(parts));

    await chooseMonth(page, "novembro de 2026");
    await expect(
      page.getByText("Nenhuma despesa neste período.")
    ).toBeVisible();
    await expect(newButtons).toHaveCount(1);
    expectSamePlaces("no mês vazio", reading, await placesOf(parts));

    await chooseMonth(page, "outubro de 2026");
    await expect(row(page, "Despesa 1")).toBeVisible();
    await expect(newButtons).toHaveCount(1);
    expectSamePlaces(
      "de volta ao mês com despesas",
      reading,
      await placesOf(parts)
    );
  });
}

test("a troca de carregando para vazio mantém a moldura da lista no mesmo lugar, com o título e o total do período dentro dela nos dois estados e sem rodapé (até 1 px), no celular e no desktop", async ({
  page,
}) => {
  const server = new FakeExpenseServer();
  let release: (() => void) | undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await openExpenses(page, server, (target) =>
    target.route("**/rpc/expense/list", async (route) => {
      await held;
      await route.fallback();
    })
  );
  const card = page.getByRole("region", { name: "Despesas do período" });
  await expect(card.getByText("Carregando…")).toBeVisible();
  const title = card.getByRole("heading", { name: "Despesas do período" });
  const periodTotal = card.getByText("Total do período", { exact: true });
  const measure = async () => {
    const box = await card.boundingBox();
    const heading = await title.boundingBox();
    const total = await periodTotal.boundingBox();
    const figure = await periodTotal
      .locator("xpath=following-sibling::*[1]")
      .boundingBox();
    return {
      figureHeight: figure?.height ?? 0,
      heading: heading?.y ?? 0,
      top: box?.y ?? 0,
      total: total?.y ?? 0,
    };
  };
  const reading = await measure();
  const bar = card.locator("[data-list-total-skeleton]");
  await expect(bar).toBeVisible();
  await expect(bar).toHaveAttribute("aria-hidden", "true");
  await expect(card.getByText("Lendo…")).toHaveCount(1);
  await expect(card.locator("[data-list-total]")).toHaveCount(0);
  release?.();
  await expect(bar).toHaveCount(0);
  await expect(card.getByText("Nenhuma despesa neste período.")).toBeVisible();
  await expect(card.locator("[data-list-total]")).toHaveCount(0);
  const empty = await measure();
  expect(Math.abs(empty.top - reading.top)).toBeLessThanOrEqual(1);
  expect(Math.abs(empty.heading - reading.heading)).toBeLessThanOrEqual(1);
  expect(reading.total).toBeGreaterThan(reading.heading);
  expect(Math.abs(empty.total - reading.total)).toBeLessThanOrEqual(1);
  expect(reading.figureHeight).toBeGreaterThan(0);
  expect(
    Math.abs(empty.figureHeight - reading.figureHeight)
  ).toBeLessThanOrEqual(1);
});

const VER_RECURRING = /[?&]ver=recorrentes(&|$)/;
const VER_CATEGORIES = /[?&]ver=categorias(&|$)/;
const VER_ANY = /[?&]ver=/;
const LAB_SCREEN = /screen=expenses/;

const segmented = (page: Page) =>
  page.getByRole("tablist", { name: "Lançamentos, recorrentes e categorias" });

test("o segmentado Lançamentos · Recorrentes · Categorias: nome acessível, endereço e controle", async ({
  page,
}) => {
  const server = new FakeExpenseServer();
  await openExpenses(page, server);
  await expect(segmented(page).getByRole("tab")).toHaveText([
    "Lançamentos",
    "Recorrentes",
    "Categorias",
  ]);
  // no `ver`: Lançamentos, with the month at the top and the way to a new expense
  await expect(
    segmented(page).getByRole("tab", { name: "Lançamentos" })
  ).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("#expense-month")).toBeVisible();
  await expect(newExpenseButton(page)).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Categorias de despesa" })
  ).toHaveCount(0);

  // the control writes the part in the address, in place: "voltar" leaves the screen, it does not walk the parts
  const steps = await page.evaluate(() => history.length);
  await page.getByRole("tab", { name: "Recorrentes" }).click();
  await expect(page).toHaveURL(VER_RECURRING);
  await expect(rulesPanel(page)).toBeVisible();
  await expect(
    rulesPanel(page).getByRole("button", { name: "Nova despesa recorrente" })
  ).toBeVisible();
  await page.getByRole("tab", { name: "Categorias" }).click();
  await expect(page).toHaveURL(VER_CATEGORIES);
  await expect(
    page
      .getByRole("tabpanel", { name: "Categorias" })
      .getByRole("tab", { name: "Arquivadas" })
  ).toBeVisible();
  await page.getByRole("tab", { name: "Lançamentos" }).click();
  await expect(page).not.toHaveURL(VER_ANY);
  expect(await page.evaluate(() => history.length)).toBe(steps);

  // the arrows walk the parts, as the other tabs of the app
  await page.getByRole("tab", { name: "Lançamentos" }).focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("tab", { name: "Recorrentes" })).toHaveAttribute(
    "aria-selected",
    "true"
  );

  // the address opens a part: what was chosen in another survives (the three stay mounted)
  await rulesPanel(page).getByRole("tab", { name: "Pausadas" }).click();
  await page.getByRole("tab", { name: "Lançamentos" }).click();
  await page.getByRole("tab", { name: "Recorrentes" }).click();
  await expect(
    rulesPanel(page).getByRole("tab", { name: "Pausadas" })
  ).toHaveAttribute("aria-selected", "true");
});

const callsOf = (server: FakeExpenseServer, procedure: string) =>
  server.calls.filter((call) => call === procedure).length;

/** A read that goes out after the ones under test: once the server has it, the earlier ones had their turn. */
async function settleWithMonth(
  page: Page,
  server: FakeExpenseServer,
  month: string
) {
  const before = callsOf(server, "expense/list");
  await chooseMonth(page, month);
  await expect.poll(() => callsOf(server, "expense/list")).toBe(before + 1);
}

const rulesList = (page: Page) =>
  rulesPanel(page).locator('[aria-busy="false"]');

test("as regras recorrentes só são lidas na primeira vez que a aba Recorrentes fica à vista", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date(NOW));
  const server = new FakeExpenseServer();
  await openExpenses(page, server);
  await expect(page.getByRole("tab", { name: "Lançamentos" })).toHaveAttribute(
    "aria-selected",
    "true"
  );
  await expect.poll(() => callsOf(server, "expense/list")).toBe(1);
  await expect.poll(() => callsOf(server, "expense/listCategories")).toBe(1);
  await settleWithMonth(page, server, "setembro de 2026");
  expect(callsOf(server, "expense/listRules")).toBe(0);

  await openRulesPanel(page);
  await expect(rulesList(page)).toBeVisible();
  expect(callsOf(server, "expense/listRules")).toBe(1);

  await page.getByRole("tab", { name: "Categorias" }).click();
  await openLaunches(page);
  await openRulesPanel(page);
  await openLaunches(page);
  await settleWithMonth(page, server, "agosto de 2026");
  expect(callsOf(server, "expense/listRules")).toBe(1);
  expect(callsOf(server, "expense/listCategories")).toBe(1);
});

test("a tela aberta direto em Recorrentes lê as regras uma vez", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date(NOW));
  const server = new FakeExpenseServer();
  await openExpenses(page, server, (current) =>
    current.addInitScript(() => {
      history.replaceState(
        history.state,
        "",
        `${window.location.pathname}${window.location.search}${window.location.search ? "&" : "?"}ver=recorrentes`
      );
    })
  );
  await expect(page.getByRole("tab", { name: "Recorrentes" })).toHaveAttribute(
    "aria-selected",
    "true"
  );
  await expect(rulesList(page)).toBeVisible();
  expect(callsOf(server, "expense/listRules")).toBe(1);
  await openLaunches(page);
  await openRulesPanel(page);
  await openLaunches(page);
  await settleWithMonth(page, server, "setembro de 2026");
  expect(callsOf(server, "expense/listRules")).toBe(1);
});

test("o endereço abre o segmento, e um ?ver= inválido cai em Lançamentos sem passo no histórico", async ({
  page,
}) => {
  const server = new FakeExpenseServer();
  await openExpenses(page, server);
  // the lab keeps its own query: the part goes beside it, and the screen reads it on its first paint
  for (const [ver, tab] of [
    ["recorrentes", "Recorrentes"],
    ["categorias", "Categorias"],
  ] as const) {
    // biome-ignore lint/performance/noAwaitInLoops: one address at a time
    await page.evaluate((value) => {
      const url = new URL(window.location.href);
      url.searchParams.set("ver", value);
      history.replaceState(history.state, "", url);
      window.dispatchEvent(new PopStateEvent("popstate"));
    }, ver);
    await expect(page.getByRole("tab", { name: tab })).toHaveAttribute(
      "aria-selected",
      "true"
    );
  }
  const steps = await page.evaluate(() => history.length);
  await page.evaluate(() => {
    const url = new URL(window.location.href);
    url.searchParams.set("ver", "xyz");
    history.replaceState(history.state, "", url);
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
  await expect(page.getByRole("tab", { name: "Lançamentos" })).toHaveAttribute(
    "aria-selected",
    "true"
  );
  await expect(page).not.toHaveURL(VER_ANY);
  await expect(page).toHaveURL(LAB_SCREEN);
  expect(await page.evaluate(() => history.length)).toBe(steps);
});

test("despesa no diálogo: Nova despesa e Editar abrem o formulário, Esc guarda o rascunho e o foco volta ao gatilho", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date(NOW));
  const server = new FakeExpenseServer();
  await openExpenses(page, server);

  await openNewExpense(page);
  const form = expenseForm(page);
  await expect(form.getByLabel("Valor", { exact: true })).toBeFocused();
  await form.getByLabel("Valor", { exact: true }).fill("80");
  // Esc closes keeping the draft (in memory): the focus goes back to "Nova despesa", and it brings the draft back
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(newExpenseButton(page)).toBeFocused();
  await openNewExpense(page);
  await expect(form.getByLabel("Valor", { exact: true })).toHaveValue("80");
  // "Cancelar" throws it away
  await form.getByRole("button", { exact: true, name: "Cancelar" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(newExpenseButton(page)).toBeFocused();
  await openNewExpense(page);
  await expect(form.getByLabel("Valor", { exact: true })).toHaveValue("");

  await fillExpense(page, {
    amount: "80",
    category: "Marketing",
    description: "Panfletos",
  });
  await form.getByRole("button", { name: "Registrar despesa" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText("Despesa registrada.")).toBeVisible();
  await expect(row(page, "Panfletos")).toContainText("R$ 80,00");

  // "Editar" of the row: the same dialog with the expense, and the focus back on that "Editar"
  const edit = await expenseEditOrigin(page, "Panfletos");
  await openExpenseEdit(page, "Panfletos");
  const editForm = page.getByRole("dialog", { name: "Editar despesa" });
  await expect(editForm.getByLabel("Valor", { exact: true })).toHaveValue(
    "80,00"
  );
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(edit).toBeFocused();
  await openExpenseEdit(page, "Panfletos");
  await editForm.getByLabel("Valor", { exact: true }).fill("95");
  await editForm.getByRole("button", { name: "Salvar alterações" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText("Despesa atualizada.")).toBeVisible();
  await expect(row(page, "Panfletos")).toContainText("R$ 95,00");
  expect(server.expenses[0]?.amount).toBe("95.00");

  // saved into another month, the row leaves the list: the focus goes to "Nova despesa", not to the page
  await openExpenseEdit(page, "Panfletos");
  await pickDate(editForm, "Data da despesa", "2026-09-15");
  await editForm.getByRole("button", { name: "Salvar alterações" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(row(page, "Panfletos")).toHaveCount(0);
  await expect(newExpenseButton(page)).toBeFocused();
});

test("categoria no diálogo: Nova categoria cria no grupo, Renomear muda o nome e o foco volta ao gatilho", async ({
  page,
}) => {
  const server = new FakeExpenseServer();
  await openExpenses(page, server);
  await page.getByRole("tab", { name: "Categorias" }).click();
  const panel = page.getByRole("tabpanel", { name: "Categorias" });
  const newCategory = panel.getByRole("button", {
    exact: true,
    name: "Nova categoria",
  });

  await newCategory.click();
  const form = page.getByRole("dialog", { name: "Nova categoria" });
  await expect(form.getByRole("combobox", { name: "Grupo" })).toBeFocused();
  // the name is required: said beside the field, with the focus on it, and nothing sent
  await form.getByRole("button", { name: "Adicionar categoria" }).click();
  await expect(form.getByText("Informe o nome da categoria.")).toBeVisible();
  await expect(form.getByLabel("Nome da categoria")).toBeFocused();
  await choose(page, form, "Grupo", "Comercial");
  await form.getByLabel("Nome da categoria").fill("Frete");
  await form.getByRole("button", { name: "Adicionar categoria" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(panel.getByText("Categoria “Frete” adicionada.")).toBeVisible();
  await expect(newCategory).toBeFocused();
  await expect(
    panel
      .getByRole("region", { name: "Comercial" })
      .getByText("Frete", { exact: true })
  ).toBeVisible();

  const rowMenu = panel.getByRole("button", { name: "Mais ações para Frete" });
  const openRename = async (menu: Locator) => {
    await menu.click();
    await page
      .getByRole("menuitem", { name: "Renomear categoria Frete" })
      .click();
  };
  await openRename(rowMenu);
  const renameForm = page.getByRole("dialog", { name: "Renomear categoria" });
  // only the name: the group of a category does not change
  await expect(renameForm.getByRole("combobox")).toHaveCount(0);
  await expect(renameForm.getByLabel("Nome da categoria")).toHaveValue("Frete");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(rowMenu).toBeFocused();
  // another device changed it meanwhile: the conflict is said inside the dialog, which keeps what was typed, and
  // saving again goes with the version the list read again
  const stored = server.categories.find((item) => item.name === "Frete");
  if (stored) {
    stored.version += 1;
  }
  await openRename(rowMenu);
  await renameForm.getByLabel("Nome da categoria").fill("Frete e entregas");
  await renameForm
    .getByRole("button", { exact: true, name: "Salvar alterações" })
    .click();
  await expect(renameForm.getByRole("alert")).toBeVisible();
  await expect(renameForm.getByLabel("Nome da categoria")).toHaveValue(
    "Frete e entregas"
  );
  await renameForm
    .getByRole("button", { exact: true, name: "Salvar alterações" })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(
    panel.getByText("Categoria “Frete e entregas” renomeada.")
  ).toBeVisible();
  await expect(
    panel.getByRole("button", { name: "Mais ações para Frete e entregas" })
  ).toBeFocused();
});

function seedExpense(
  server: FakeExpenseServer,
  n: number,
  amount: string,
  categoryIndex = 1
) {
  const cat = server.categories[categoryIndex];
  if (cat === undefined) {
    throw new Error("categoria do teste");
  }
  server.expenses.push({
    amount,
    categoryGroup: cat.groupKey,
    categoryId: cat.id,
    categoryName: cat.name,
    competenceOn: TODAY,
    createdAt: NOW,
    description: `Despesa ${n}`,
    id: uuid(500 + n),
    organizationId: ORGANIZATION,
    payee: null,
    recurringRuleId: null,
    saleId: null,
    status: "active",
    updatedAt: NOW,
    version: 1,
    voidedAt: null,
  });
}

for (const viewport of FORM_VIEWPORTS) {
  test(`o rodapé Total na tela, a ${viewport.name} px: sem página pendente não aparece e o Total do período fica sozinho`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.clock.setFixedTime(new Date(NOW));
    const server = new FakeExpenseServer();
    seedExpense(server, 1, "0.10");
    seedExpense(server, 2, "0.20");
    seedExpense(server, 3, "1500.50");
    await openExpenses(page, server);

    await expect(page.getByText("Total do período")).toBeVisible();
    await expect(page.getByText("R$ 1.500,80").first()).toBeVisible();
    await expect(page.getByText("3 despesas").first()).toBeVisible();
    await expect(page.locator("[data-list-total]")).toHaveCount(0);

    await filterCategory(page, "Marketing");
    await expect(page.getByText(EMPTY_WITH_FILTERS)).toBeVisible();
    await expect(page.locator("[data-list-total]")).toHaveCount(0);
  });
}

for (const viewport of [
  { height: 740, name: "320", width: 320 },
  ...FORM_VIEWPORTS,
]) {
  test(`o rodapé Total na tela, a ${viewport.name} px: com página pendente a contagem diz "há mais" sem quebrar a linha`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.clock.setFixedTime(new Date(NOW));
    const server = new FakeExpenseServer();
    for (let n = 1; n <= 51; n += 1) {
      seedExpense(server, n, "1500.50");
    }
    await openExpenses(page, server);
    const footer = page.locator("[data-list-total]");
    await expect(footer).toContainText("50 despesas · há mais");
    const totalValue = footer.locator(".tabular-nums").first();
    await expect(totalValue).toHaveCSS("text-align", "right");
    await expect(totalValue).toHaveCSS("font-variant-numeric", TABULAR_NUMS);
    const count = footer.getByText("50 despesas · há mais");
    const countBox = await count.boundingBox();
    const valueBox = await footer
      .locator(".tabular-nums")
      .first()
      .boundingBox();
    expect(countBox?.height ?? 99).toBeLessThanOrEqual(24);
    expect(valueBox).not.toBeNull();
    if (viewport.width === 320) {
      // 15 rem inside the box: the count and the total do not fit side by side, so the total goes under the count
      expect(valueBox?.y ?? 0).toBeGreaterThanOrEqual(
        (countBox?.y ?? 0) + (countBox?.height ?? 0) - 1
      );
    } else {
      const labelBox = await footer.locator("p").first().boundingBox();
      expect(
        Math.abs((valueBox?.y ?? 0) - (labelBox?.y ?? 0))
      ).toBeLessThanOrEqual(2);
    }
    const overflow = await footer.evaluate(
      (node) => node.scrollWidth - node.clientWidth
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });
}

for (const width of [640, 1280]) {
  test(`o rodapé Total na tela, a ${width} px: o total termina onde terminam os valores das linhas, Ativas e Anuladas`, async ({
    page,
  }) => {
    await page.setViewportSize({ height: 800, width });
    await page.clock.setFixedTime(new Date(NOW));
    const server = new FakeExpenseServer();
    for (let n = 1; n <= 51; n += 1) {
      seedExpense(server, n, "1500.50");
    }
    for (let n = 52; n <= 102; n += 1) {
      seedExpense(server, n, "20.00");
    }
    for (const voided of server.expenses.slice(51)) {
      voided.status = "voided";
      voided.voidedAt = NOW;
    }
    await openExpenses(page, server);

    const rightEdge = async (locator: Locator) => {
      const box = await locator.boundingBox();
      expect(box).not.toBeNull();
      return (box?.x ?? 0) + (box?.width ?? 0);
    };
    const footerValue = page.locator("[data-list-total] .tabular-nums").first();
    const rowValues = page.locator("[data-expense-id] [data-money]");
    const expectColumn = async () => {
      await expect(rowValues).toHaveCount(50);
      await expect(footerValue).not.toHaveText("…");
      const total = await rightEdge(footerValue);
      const first = await rightEdge(rowValues.nth(0));
      const second = await rightEdge(rowValues.nth(49));
      expect(Math.abs(total - first)).toBeLessThanOrEqual(0.5);
      expect(Math.abs(total - second)).toBeLessThanOrEqual(0.5);
    };
    await expectColumn();
    await showStatus(page, "Anuladas");
    await expectColumn();
  });
}

const BY_CATEGORY = "Por categoria";
const REMOVE_FILTER = /^Tirar o filtro/;
const byCategory = (page: Page) =>
  page.getByRole("region", { exact: true, name: BY_CATEGORY });
const categoryButton = (page: Page, name: string) =>
  byCategory(page).getByRole("button", {
    name: new RegExp(`^Filtrar por ${name}( |$)`),
  });

function seedSplit(server: FakeExpenseServer) {
  server.splitByCategory = true;
  seedExpense(server, 1, "300.00", 0);
  seedExpense(server, 2, "300.00", 0);
  seedExpense(server, 3, "200.00", 1);
  seedExpense(server, 4, "100.00", 1);
  seedExpense(server, 5, "100.00", 2);
}

test("por categoria: cada linha escreve o nome, o percentual e o valor, a soma é o total do período e a tela não faz leitura a mais", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date(NOW));
  const server = new FakeExpenseServer();
  seedSplit(server);
  await openExpenses(page, server);

  const block = byCategory(page);
  await expect(block).toBeVisible();
  const lines = block.locator("[data-share-line]");
  await expect(lines).toHaveCount(3);
  await expect(lines.nth(0)).toContainText("Marketing");
  await expect(lines.nth(0)).toContainText("60%");
  await expect(lines.nth(0)).toContainText("R$ 600,00");
  await expect(lines.nth(1)).toContainText("Aluguel");
  await expect(lines.nth(1)).toContainText("30%");
  await expect(lines.nth(1)).toContainText("R$ 300,00");
  await expect(lines.nth(2)).toContainText("Impostos");
  await expect(lines.nth(2)).toContainText("10%");
  await expect(lines.nth(2)).toContainText("R$ 100,00");
  await expect(page.getByText("Total do período").locator("..")).toContainText(
    "R$ 1.000,00"
  );

  const widths = () =>
    block.locator("[data-share-track]").evaluateAll((tracks) =>
      tracks.map((track) => {
        const fill = track.firstElementChild as HTMLElement;
        return (
          fill.getBoundingClientRect().width /
          track.getBoundingClientRect().width
        );
      })
    );
  await expect
    .poll(async () => (await widths()).map((width) => Math.round(width * 100)))
    .toEqual([100, 50, 17]);
  await expect(block.locator("[data-share-track]")).toHaveCount(3);
  await expect(
    block.locator('[data-share-track]:not([aria-hidden="true"])')
  ).toHaveCount(0);

  expect(
    await axeFaults(page, '[aria-labelledby="expense-by-category-title"]')
  ).toEqual([]);
  expect(callsOf(server, "expense/list")).toBe(1);
  expect(callsOf(server, "expense/listCategories")).toBe(1);
});

test("por categoria: tocar numa linha aplica o filtro de Categoria da barra, o bloco sai e tirar a pílula o traz de volta, com 44 px de área e foco visível", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date(NOW));
  const server = new FakeExpenseServer();
  seedSplit(server);
  await openExpenses(page, server);

  const target = categoryButton(page, "Aluguel");
  await expect(target).toBeVisible();
  const box = await target.boundingBox();
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  const first = categoryButton(page, "Marketing");
  await filterButton(page).focus();
  await page.keyboard.press("Tab");
  await expect(first).toBeFocused();
  await expect(first).toHaveCSS("outline-style", "solid");
  await expect(first).toHaveCSS("outline-width", "3px");

  const before = callsOf(server, "expense/list");
  await target.click();
  await expect(filterPill(page, "Categoria")).toContainText("Aluguel");
  await expect(byCategory(page)).toHaveCount(0);
  await expect(page.locator("[data-expense-id]")).toHaveCount(2);
  await expect(filterButton(page)).toBeFocused();
  await expect.poll(() => callsOf(server, "expense/list")).toBe(before + 1);

  await filterBar(page).getByRole("button", { name: REMOVE_FILTER }).click();
  await expect(filterPill(page, "Categoria")).toHaveCount(0);
  await expect(byCategory(page)).toBeVisible();
  await expect(page.locator("[data-expense-id]")).toHaveCount(5);
});

test("por categoria: com Anuladas, com menos de duas categorias no mês e com um servidor sem o campo o bloco não aparece", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date(NOW));
  const server = new FakeExpenseServer();
  seedSplit(server);
  await openExpenses(page, server);
  await expect(byCategory(page)).toBeVisible();

  await showStatus(page, "Anuladas");
  await expect(page.getByText(EMPTY_VOIDED)).toBeVisible();
  await expect(byCategory(page)).toHaveCount(0);
  await showStatus(page, "Ativas");
  await expect(byCategory(page)).toBeVisible();

  await chooseMonth(page, "setembro de 2026");
  await expect(page.getByText("Nenhuma despesa neste período.")).toBeVisible();
  await expect(byCategory(page)).toHaveCount(0);
});

test("por categoria: um servidor sem totalsByCategory deixa a tela como era, sem o bloco nem texto de 'Sem categoria'", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date(NOW));
  const server = new FakeExpenseServer();
  seedSplit(server);
  server.splitByCategory = false;
  await openExpenses(page, server);
  await expect(page.locator("[data-expense-id]")).toHaveCount(5);
  await expect(byCategory(page)).toHaveCount(0);
  await expect(page.getByText("Sem categoria")).toHaveCount(0);
});

test("por categoria: ao trocar de mês o bloco guarda o lugar em esqueleto com a forma das linhas e a lista não anda (CLS até 0,01)", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date(NOW));
  await page.addInitScript(() => {
    const holder = window as unknown as { __shift: number };
    holder.__shift = 0;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        const shift = entry as PerformanceEntry & {
          hadRecentInput: boolean;
          value: number;
        };
        if (!shift.hadRecentInput) {
          holder.__shift += shift.value;
        }
      }
    }).observe({ buffered: true, type: "layout-shift" });
  });
  const server = new FakeExpenseServer();
  seedSplit(server);
  for (const expense of [...server.expenses]) {
    server.expenses.push({
      ...expense,
      competenceOn: "2026-09-14",
      id: uuid(900 + server.expenses.length),
    });
  }
  await openExpenses(page, server);
  await expect(byCategory(page).locator("[data-share-line]")).toHaveCount(3);

  let release: () => void = () => undefined;
  server.listGate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await chooseMonth(page, "setembro de 2026");
  await expect(byCategory(page).locator("[data-share-skeleton]")).toBeVisible();
  const card = page.getByRole("region", { name: "Despesas do período" });
  const reserved = await placesOf({ list: card });
  await page.evaluate(() => {
    (window as unknown as { __shift: number }).__shift = 0;
  });
  release();
  await expect(byCategory(page).locator("[data-share-line]")).toHaveCount(3);
  await expect(page.locator("[data-expense-id]")).toHaveCount(5);
  expectSamePlaces(
    "com as linhas no lugar do esqueleto",
    reserved,
    await placesOf({ list: card })
  );
  expect(
    await page.evaluate(
      () => (window as unknown as { __shift: number }).__shift
    )
  ).toBeLessThanOrEqual(0.01);
});

const SHARE_SHAPES = [
  { amounts: ["1500.50", "600.00", "100.00"], shape: "stacked", width: 320 },
  {
    amounts: ["1234567.89", "600.00", "100.00"],
    shape: "stacked",
    width: 360,
  },
  {
    amounts: ["12345678.90", "600.00", "100.00"],
    shape: "inline",
    width: 376,
  },
  { amounts: ["1234567.89", "600.00", "100.00"], shape: "inline", width: 1280 },
] as const;

for (const { amounts, shape, width } of SHARE_SHAPES) {
  test(`por categoria a ${width} px: todas as linhas têm a mesma forma (${shape}) e o esqueleto tem a altura delas`, async ({
    page,
  }) => {
    await page.setViewportSize({ height: 800, width });
    await page.clock.setFixedTime(new Date(NOW));
    const server = new FakeExpenseServer();
    server.splitByCategory = true;
    amounts.forEach((amount, index) => {
      seedExpense(server, index + 1, amount, index);
    });
    await openExpenses(page, server);
    const lines = byCategory(page).locator("[data-share-line]");
    await expect(lines).toHaveCount(3);
    const measures = await lines.evaluateAll((elements) =>
      elements.map((element) => {
        const box = element.getBoundingClientRect();
        const name = element.querySelector("span.font-medium");
        const money = element.querySelector("[data-money]");
        if (!(name && money)) {
          throw new Error("the name or the amount is gone from the line");
        }
        const nameBox = name.getBoundingClientRect();
        const moneyBox = money.getBoundingClientRect();
        return {
          height: box.height,
          inside:
            moneyBox.left >= box.left - 0.5 &&
            moneyBox.right <= box.right + 0.5,
          moneyBelow: moneyBox.top >= nameBox.bottom - 1,
          rightGap: box.right - moneyBox.right,
        };
      })
    );
    for (const measure of measures) {
      expect(measure.inside, "an amount passes the edge of its line").toBe(
        true
      );
      expect(measure.moneyBelow).toBe(shape === "stacked");
      expect(
        Math.abs(measure.rightGap - (measures[0]?.rightGap ?? 0))
      ).toBeLessThan(1);
      expect(
        Math.abs(measure.height - (measures[0]?.height ?? 0))
      ).toBeLessThan(1);
    }
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth
      ),
      "the page scrolls sideways"
    ).toBeLessThanOrEqual(0);

    const lineHeight = measures[0]?.height ?? 0;
    const listBox = await byCategory(page)
      .locator("ul")
      .evaluate((element) => {
        const box = element.getBoundingClientRect();
        return { left: box.left, width: box.width };
      });
    let release: () => void = () => undefined;
    server.listGate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await chooseMonth(page, "setembro de 2026");
    const ghosts = byCategory(page).locator("[data-slot=share-row-skeleton]");
    await expect(ghosts).toHaveCount(3);
    const ghostBoxes = await ghosts.evaluateAll((elements) =>
      elements.map((element) => {
        const box = element.getBoundingClientRect();
        return { height: box.height, left: box.left, width: box.width };
      })
    );
    release();
    for (const ghost of ghostBoxes) {
      expect(Math.abs(ghost.height - lineHeight)).toBeLessThanOrEqual(1);
      expect(
        Math.abs(ghost.left - listBox.left),
        "the ghost line does not start where the lines start"
      ).toBeLessThanOrEqual(1);
      expect(
        Math.abs(ghost.width - listBox.width),
        "the ghost line is not as wide as the lines"
      ).toBeLessThanOrEqual(1);
    }
  });
}

const CATEGORIES_SKELETON_VIEWPORTS = [
  { height: 740, width: 360 },
  { height: 800, width: 1280 },
] as const;
const FIRST_SECTION_ROWS = 4;

for (const viewport of CATEGORIES_SKELETON_VIEWPORTS) {
  test(`categorias a ${viewport.width} px: o esqueleto guarda o lugar do topo, do cabeçalho e das 4 linhas da primeira seção, e a tela não anda (CLS até 0,01)`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.clock.setFixedTime(new Date(NOW));
    await page.addInitScript(() => {
      const holder = window as unknown as { __shift: number };
      holder.__shift = 0;
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          const shift = entry as PerformanceEntry & {
            hadRecentInput: boolean;
            value: number;
          };
          if (!shift.hadRecentInput) {
            holder.__shift += shift.value;
          }
        }
      }).observe({ buffered: true, type: "layout-shift" });
    });
    const server = new FakeExpenseServer();
    server.categories.splice(
      0,
      server.categories.length,
      ...DEFAULT_EXPENSE_CATEGORIES.map((factory, index) =>
        category(index + 1, factory.group, factory.name)
      )
    );
    let release: () => void = () => undefined;
    server.categoriesGate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await openExpenses(page, server);
    await page.getByRole("tab", { name: "Categorias" }).click();
    const panel = page.getByRole("tabpanel", { name: "Categorias" });
    const block = panel.locator("[data-list-block]").first();
    const rows = block.locator(
      "[data-list-block-row], [data-slot='menu-row-skeleton']"
    );
    await expect(block).toHaveAttribute("data-state", "loading");
    await expect(rows).toHaveCount(FIRST_SECTION_ROWS);
    const parts = () => {
      const places: Record<string, Locator> = {
        cabeçalho: block.locator("[data-slot='block-header']"),
        painel: block,
      };
      for (let index = 0; index < FIRST_SECTION_ROWS; index += 1) {
        places[`linha ${index + 1}`] = rows
          .nth(index)
          .locator("xpath=self::li | self::div/parent::div");
      }
      return places;
    };
    const heightOf = async () => (await block.boundingBox())?.height ?? 0;
    const reserved = await placesOf(parts());
    const reservedHeight = await heightOf();
    await page.evaluate(() => {
      (window as unknown as { __shift: number }).__shift = 0;
    });
    release();
    await expect(block).toHaveAttribute("data-state", "rows");
    await expect(panel.locator("#expense-group-commercial")).toBeVisible();
    await expect(
      panel.locator("[data-list-block]").first().locator("[data-category-id]")
    ).toHaveCount(FIRST_SECTION_ROWS);
    expectSamePlaces(
      "com as linhas da primeira seção no lugar do esqueleto",
      reserved,
      await placesOf(parts())
    );
    expect(Math.abs((await heightOf()) - reservedHeight)).toBeLessThanOrEqual(
      1
    );
    await page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
        )
    );
    expect(
      await page.evaluate(
        () => (window as unknown as { __shift: number }).__shift
      )
    ).toBeLessThanOrEqual(0.01);
  });
}

test.describe("a 320 px com letra de 20 px", () => {
  skipOutsideChromium();

  reflowTest(
    "o rodapé Total na tela empilha a contagem e o valor, com as duas casas, dentro da janela, e some sem página pendente",
    async ({ page }) => {
      await openReflowViewport(page);
      await page.clock.setFixedTime(new Date(NOW));
      const server = new FakeExpenseServer();
      for (let n = 1; n <= 51; n += 1) {
        seedExpense(server, n, "1500.50");
      }
      await openExpenses(page, server);
      await expectReflowFont(page);

      const footer = page.locator("[data-list-total]");
      await expect(footer).toContainText("50 despesas · há mais");
      const value = footer.locator(".tabular-nums").first();
      await expect(value).toHaveText("R$ 75.025,00");
      const [footerBox, valueBox, countBox] = await Promise.all([
        footer.boundingBox(),
        value.boundingBox(),
        footer.getByText("50 despesas · há mais").boundingBox(),
      ]);
      expect(footerBox).not.toBeNull();
      expect(valueBox).not.toBeNull();
      expect(countBox).not.toBeNull();
      expect((valueBox?.x ?? 0) + (valueBox?.width ?? 0)).toBeLessThanOrEqual(
        (footerBox?.x ?? 0) + (footerBox?.width ?? 0)
      );
      expect(valueBox?.y ?? 0).toBeGreaterThanOrEqual(
        (countBox?.y ?? 0) + (countBox?.height ?? 0) - 1
      );
      await assertNothingClipped(footer);
      await assertNoEllipsis(footer);
      await assertNoPageScroll(page);

      await filterCategory(page, "Marketing");
      await expect(page.getByText(EMPTY_WITH_FILTERS)).toBeVisible();
      await expect(footer).toHaveCount(0);
    }
  );

  reflowTest(
    "em toda linha o … fica na borda direita da linha, sem Editar ao lado, com o valor curto e com o valor que quebra",
    async ({ page }) => {
      await openReflowViewport(page);
      await page.clock.setFixedTime(new Date(NOW));
      const server = new FakeExpenseServer();
      const amounts = ["15.00", "1500.50", "12345678.90", "987654321.99"];
      for (const [index, amount] of amounts.entries()) {
        seedExpense(server, index + 1, amount);
      }
      await openExpenses(page, server);
      await expectReflowFont(page);

      const measureRow = async (name: string) => {
        const item = listedExpense(page, name);
        await item.scrollIntoViewIfNeeded();
        const content = await item.evaluate(
          (element) =>
            element.getBoundingClientRect().right -
            Number.parseFloat(getComputedStyle(element).paddingRight)
        );
        await expect(
          item.getByRole("button", { name: `Editar despesa ${name}` }),
          `${name}: abaixo de 30 rem o Editar é item do menu`
        ).toHaveCount(0);
        const more = await boxOrFail(
          item.getByRole("button", { name: `Mais ações para ${name}` })
        );
        const overflow = await item.evaluate(
          (element) => element.scrollWidth - element.clientWidth
        );
        return { content, more, name, overflow };
      };
      const rows: Awaited<ReturnType<typeof measureRow>>[] = [];
      for (const [index] of amounts.entries()) {
        // biome-ignore lint/performance/noAwaitInLoops: each row is scrolled to and read on its own, in order
        rows.push(await measureRow(`Despesa ${index + 1}`));
      }
      for (const { content, more, name, overflow } of rows) {
        expect(
          overflow,
          `${name}: o valor e o … cabem na linha, sem rolar`
        ).toBeLessThanOrEqual(0);
        expect(
          Math.abs(more.x + more.width - content),
          `${name}: o … não termina na borda direita da linha`
        ).toBeLessThanOrEqual(1);
      }
      await assertNoPageScroll(page);
    }
  );
});
