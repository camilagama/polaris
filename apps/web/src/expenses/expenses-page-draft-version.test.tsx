// @vitest-environment happy-dom
import type {
  ExpenseCategoryReadModel,
  ExpenseReadModel,
  ExpenseRuleReadModel,
} from "@polaris/contracts";
import {
  cleanup,
  configure,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  archiveRule: vi.fn(),
  list: vi.fn(),
  listCategories: vi.fn(),
  listRules: vi.fn(),
  restore: vi.fn(),
  restoreRule: vi.fn(),
  update: vi.fn(),
  updateRule: vi.fn(),
  void: vi.fn(),
}));

vi.mock("../lib/orpc", () => ({ orpcClient: { expense: api } }));

vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: (signal: AbortSignal) => Promise<unknown>) =>
    read(new AbortController().signal),
}));

vi.mock("../lib/period-summary-stale", () => ({
  markPeriodSummaryStale: vi.fn(),
}));

vi.mock("../lib/motion-level", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/motion-level")>()),
  useMotionLevel: () => "none" as const,
}));

import { StaticOrganizationProvider } from "../lib/current-organization";
import { ExpensesPage } from "./expenses-page";

vi.setConfig({ testTimeout: 20_000 });
configure({ asyncUtilTimeout: 10_000 });

const organizationId = "org_1";
const NOW = new Date("2026-11-15T15:00:00.000Z");
const FRETE = "f0000000-0000-4000-8000-000000000001";
const EXPENSE_ONE = "e0000001-0000-4000-8000-000000000000";
const EXPENSE_TWO = "e0000002-0000-4000-8000-000000000000";
const RENT = "d0000001-0000-4000-8000-000000000000";
const POWER = "d0000002-0000-4000-8000-000000000000";
const TYPED = " de sábado";
const EXPENSE_CONFLICT =
  "Esta despesa mudou em outro lugar, foi anulada ou a categoria escolhida não está mais disponível. Os dados foram recarregados; abra a despesa de novo para editar.";
const RULE_CONFLICT =
  "Esta despesa recorrente mudou em outro lugar, ou a categoria escolhida não está mais disponível. Os dados foram recarregados; abra a recorrência de novo para editar.";

const category: ExpenseCategoryReadModel = {
  archivedAt: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  groupKey: "operational",
  id: FRETE,
  name: "Frete",
  organizationId,
  status: "active",
  systemKey: null,
  updatedAt: "2026-01-01T00:00:00.000Z",
  version: 1,
};

function expense(id: string, description: string): ExpenseReadModel {
  return {
    amount: "10.00",
    categoryGroup: "operational",
    categoryId: FRETE,
    categoryName: "Frete",
    competenceOn: "2026-11-10",
    createdAt: "2026-11-10T12:00:00.000Z",
    description,
    id,
    organizationId,
    payee: null,
    recurringRuleId: null,
    saleId: null,
    status: "active",
    updatedAt: "2026-11-10T12:00:00.000Z",
    version: 1,
    voidedAt: null,
  };
}

function rule(id: string, description: string): ExpenseRuleReadModel {
  return {
    amount: "10.00",
    categoryGroup: "operational",
    categoryId: FRETE,
    categoryName: "Frete",
    description,
    endsOn: null,
    frequency: "monthly",
    id,
    nextOccurrenceOn: "2026-12-05",
    payee: null,
    startsOn: "2026-01-05",
    status: "active",
    version: 1,
  } as unknown as ExpenseRuleReadModel;
}

interface Row {
  id: string;
  version: number;
}

/** What the server holds: the reads give it back and a write on another version is refused, as the real one does. */
let expenses: ExpenseReadModel[] = [];
let rules: ExpenseRuleReadModel[] = [];

const conflict = () =>
  Object.assign(new Error("version_conflict"), {
    code: "CONFLICT",
    data: { reason: "version_conflict" },
    status: 409,
  });

function write<T extends Row>(
  rows: T[],
  input: { expectedVersion: number; id: string },
  changes: Partial<T>
): { next: T; rows: T[] } {
  const row = rows.find((item) => item.id === input.id);
  if (row?.version !== input.expectedVersion) {
    throw conflict();
  }
  const next = { ...row, ...changes, version: row.version + 1 };
  return {
    next,
    rows: rows.map((item) => (item.id === input.id ? next : item)),
  };
}

type Input = Parameters<typeof write>[1];

function writeExpense(input: Input, changes: Partial<ExpenseReadModel>) {
  const written = write(expenses, input, changes);
  expenses = written.rows;
  return written.next;
}

function writeRule(input: Input, changes: Partial<ExpenseRuleReadModel>) {
  const written = write(rules, input, changes);
  rules = written.rows;
  return written.next;
}

/** A change made on another device: the screen only learns of it at its next read. */
function changedElsewhere() {
  expenses = expenses.map((row) =>
    row.id === EXPENSE_ONE
      ? { ...row, amount: "77.00", version: row.version + 1 }
      : row
  );
  rules = rules.map((row) =>
    row.id === RENT
      ? { ...row, amount: "77.00", version: row.version + 1 }
      : row
  );
}

type User = ReturnType<typeof userEvent.setup>;

function renderPage(address = "/expenses") {
  window.history.replaceState(null, "", address);
  render(
    <StaticOrganizationProvider
      organization={{
        id: organizationId,
        name: "Loja do teste",
        role: "owner",
        timezone: "America/Sao_Paulo",
      }}
    >
      <ExpensesPage />
    </StaticOrganizationProvider>
  );
  return userEvent.setup();
}

const field = (label: string) => screen.getByLabelText<HTMLInputElement>(label);
const text = () => document.body.textContent ?? "";
const closed = () =>
  waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

async function pressEscape(user: User) {
  await user.keyboard("{Escape}");
  await closed();
}

async function press(user: User, role: "button" | "menuitem", name: string) {
  await user.click(await screen.findByRole(role, { name }));
}

async function save(user: User) {
  await press(user, "button", "Salvar alterações");
}

interface Screen {
  address: string;
  conflictText: string;
  editButton: string;
  /** The other row's command: it makes the screen read its list again. */
  rereadByOtherRow: (user: User) => Promise<void>;
  update: typeof api.update;
  valueLabel: string;
}

const EXPENSES_SCREEN: Screen = {
  address: "/expenses",
  conflictText: EXPENSE_CONFLICT,
  editButton: "Editar despesa Despesa 1",
  rereadByOtherRow: async (user) => {
    await press(user, "button", "Mais ações para Despesa 2");
    await press(user, "menuitem", "Anular despesa Despesa 2");
    await waitFor(() => expect(text()).toContain("R$ 77,00"));
  },
  update: api.update,
  valueLabel: "Valor",
};

const RULES_SCREEN: Screen = {
  address: "/expenses?ver=recorrentes",
  conflictText: RULE_CONFLICT,
  editButton: "Editar despesa recorrente Aluguel",
  rereadByOtherRow: async (user) => {
    await press(user, "button", "Mais ações para Energia");
    await press(user, "menuitem", "Pausar despesa recorrente Energia");
    await waitFor(() => expect(text()).toContain("R$ 77,00"));
  },
  update: api.updateRule,
  valueLabel: "Valor de cada ocorrência",
};

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  for (const mock of Object.values(api)) {
    mock.mockReset();
  }
  expenses = [
    expense(EXPENSE_ONE, "Despesa 1"),
    expense(EXPENSE_TWO, "Despesa 2"),
  ];
  rules = [rule(RENT, "Aluguel"), rule(POWER, "Energia")];
  api.list.mockImplementation(() =>
    Promise.resolve({
      count: expenses.length,
      expenses,
      nextCursor: null,
      total: "20.00",
    })
  );
  api.listCategories.mockResolvedValue({ categories: [category] });
  api.listRules.mockImplementation(() => Promise.resolve({ rules }));
  api.update.mockImplementation(async (input) => ({
    expense: writeExpense(input, { description: input.description }),
  }));
  api.updateRule.mockImplementation(async (input) => ({
    rule: writeRule(input, { description: input.description }),
  }));
  api.void.mockImplementation(async (input) => ({
    changed: true,
    expense: writeExpense(input, {
      status: "voided",
      voidedAt: NOW.toISOString(),
    }),
  }));
  api.restore.mockImplementation(async (input) => ({
    changed: true,
    expense: writeExpense(input, { status: "active", voidedAt: null }),
  }));
  api.archiveRule.mockImplementation(async (input) => ({
    rule: writeRule(input, { status: "archived" }),
  }));
  api.restoreRule.mockImplementation(async (input) => ({
    rule: writeRule(input, { status: "active" }),
  }));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe.each([
  ["Despesas", EXPENSES_SCREEN],
  ["Recorrentes", RULES_SCREEN],
])("o rascunho reaberto em %s", (_name, on) => {
  it("leva a versão em que foi digitado, e a troca do outro aparelho fica", async () => {
    const user = renderPage(on.address);
    await press(user, "button", on.editButton);
    await user.type(field("Descrição"), TYPED);
    await pressEscape(user);

    changedElsewhere();
    await on.rereadByOtherRow(user);
    await press(user, "button", on.editButton);
    expect(field("Descrição").value).toContain(TYPED);
    // bringing the draft back is not typing it on the row as it is now
    await pressEscape(user);
    await press(user, "button", on.editButton);
    await save(user);

    expect(on.update).toHaveBeenCalledWith(
      expect.objectContaining({ expectedVersion: 1 })
    );
    await waitFor(() => expect(text()).toContain(on.conflictText));
    await closed();
    expect(on.update).toHaveBeenCalledTimes(1);

    // the conflict threw the draft away: the next opening is the row as it is now
    await press(user, "button", on.editButton);
    expect(field(on.valueLabel).value).toBe("77,00");
    expect(field("Descrição").value).not.toContain(TYPED);
    await save(user);
    expect(on.update).toHaveBeenLastCalledWith(
      expect.objectContaining({ expectedVersion: 2 })
    );
  });

  it("sem nada digitado, reabrir usa a linha nova", async () => {
    const user = renderPage(on.address);
    await press(user, "button", on.editButton);
    await pressEscape(user);

    changedElsewhere();
    await on.rereadByOtherRow(user);
    await press(user, "button", on.editButton);
    expect(field(on.valueLabel).value).toBe("77,00");
    await save(user);

    expect(on.update).toHaveBeenCalledWith(
      expect.objectContaining({ expectedVersion: 2 })
    );
    await closed();
    expect(text()).not.toContain(on.conflictText);
  });
});

describe("o que a própria tela faz na linha não vira conflito", () => {
  it("anular e desfazer uma despesa com rascunho guardado", async () => {
    const user = renderPage();
    await press(user, "button", "Editar despesa Despesa 1");
    await user.type(field("Descrição"), TYPED);
    await pressEscape(user);

    await press(user, "button", "Mais ações para Despesa 1");
    await press(user, "menuitem", "Anular despesa Despesa 1");
    await press(user, "button", "Desfazer");
    await press(user, "button", "Editar despesa Despesa 1");
    await save(user);

    expect(api.update).toHaveBeenCalledWith(
      expect.objectContaining({
        description: `Despesa 1${TYPED}`,
        expectedVersion: 3,
      })
    );
    await closed();
    expect(text()).not.toContain(EXPENSE_CONFLICT);
  });

  it("pausar e retomar uma recorrente com rascunho guardado", async () => {
    const user = renderPage("/expenses?ver=recorrentes");
    await press(user, "button", "Editar despesa recorrente Aluguel");
    await user.type(field("Descrição"), TYPED);
    await pressEscape(user);

    await press(user, "button", "Mais ações para Aluguel");
    await press(user, "menuitem", "Pausar despesa recorrente Aluguel");
    await user.click(await screen.findByRole("tab", { name: "Pausadas" }));
    await press(user, "button", "Mais ações para Aluguel");
    await press(user, "menuitem", "Retomar despesa recorrente Aluguel");
    await user.click(await screen.findByRole("tab", { name: "Ativas" }));
    await press(user, "button", "Editar despesa recorrente Aluguel");
    await save(user);

    expect(api.updateRule).toHaveBeenCalledWith(
      expect.objectContaining({
        description: `Aluguel${TYPED}`,
        expectedVersion: 3,
      })
    );
    await closed();
    expect(text()).not.toContain(RULE_CONFLICT);
  });

  it("salvar logo depois de pausar, com a releitura ainda em curso", async () => {
    const user = renderPage("/expenses?ver=recorrentes");
    await press(user, "button", "Editar despesa recorrente Aluguel");
    await user.type(field("Descrição"), TYPED);
    await pressEscape(user);

    // the pause is accepted and its row is on screen, but the reads that follow it have not answered yet
    api.list.mockReturnValue(new Promise(() => undefined));
    await press(user, "button", "Mais ações para Aluguel");
    await press(user, "menuitem", "Pausar despesa recorrente Aluguel");
    await user.click(await screen.findByRole("tab", { name: "Pausadas" }));
    await press(user, "button", "Editar despesa recorrente Aluguel");
    await save(user);

    expect(api.updateRule).toHaveBeenCalledWith(
      expect.objectContaining({ expectedVersion: 2 })
    );
  });

  it("anular depois da troca de outro aparelho não adota a versão dele", async () => {
    const user = renderPage();
    await press(user, "button", "Editar despesa Despesa 1");
    await user.type(field("Descrição"), TYPED);
    await pressEscape(user);

    changedElsewhere();
    await EXPENSES_SCREEN.rereadByOtherRow(user);
    await press(user, "button", "Mais ações para Despesa 1");
    await press(user, "menuitem", "Anular despesa Despesa 1");
    await press(user, "button", "Desfazer");
    await press(user, "button", "Editar despesa Despesa 1");
    await save(user);

    expect(api.update).toHaveBeenCalledWith(
      expect.objectContaining({ expectedVersion: 1 })
    );
    await waitFor(() => expect(text()).toContain(EXPENSE_CONFLICT));
  });
});
