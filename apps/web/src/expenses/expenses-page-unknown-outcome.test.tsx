// @vitest-environment happy-dom
import type {
  ExpenseCategoryReadModel,
  ExpenseReadModel,
  ExpenseRuleReadModel,
} from "@polaris/contracts";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  create: vi.fn(),
  createCategory: vi.fn(),
  list: vi.fn(),
  listCategories: vi.fn(),
  listRules: vi.fn(),
  restore: vi.fn(),
  updateRule: vi.fn(),
  void: vi.fn(),
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    expense: {
      create: api.create,
      createCategory: api.createCategory,
      list: api.list,
      listCategories: api.listCategories,
      listRules: api.listRules,
      restore: api.restore,
      updateRule: api.updateRule,
      void: api.void,
    },
  },
}));

vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: (signal: AbortSignal) => Promise<unknown>) =>
    read(new AbortController().signal),
}));

import { StaticOrganizationProvider } from "../lib/current-organization";
import { CHANGE_FAULT_UNKNOWN } from "../lib/rpc-error";
import { ExpensesPage } from "./expenses-page";

vi.setConfig({ testTimeout: 20_000 });

const organizationId = "org_1";
const NOW = new Date("2026-11-15T15:00:00.000Z");
const FRETE = "f0000000-0000-4000-8000-000000000001";
const RENT_RULE = "b0000000-0000-4000-8000-000000000001";
const FRETE_OPTION = /Frete/;
const READ_FAILED_TEXT = "Não foi possível carregar as despesas";

const noAnswer = () => new TypeError("Failed to fetch");
const serverFault = (status: number) =>
  Object.assign(new Error(`status ${status}`), {
    code: status === 502 ? "BAD_GATEWAY" : "INTERNAL_SERVER_ERROR",
    status,
  });
const badRequest = () =>
  Object.assign(new Error("bad"), { code: "BAD_REQUEST", status: 400 });

function category(): ExpenseCategoryReadModel {
  return {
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
}

function expense(
  index: number,
  status: "active" | "voided" = "active"
): ExpenseReadModel {
  return {
    amount: "10.00",
    categoryGroup: "operational",
    categoryId: FRETE,
    categoryName: "Frete",
    competenceOn: "2026-11-10",
    createdAt: "2026-11-10T12:00:00.000Z",
    description: `Despesa ${index}`,
    id: `e000000${index}-0000-4000-8000-000000000000`,
    organizationId,
    payee: null,
    recurringRuleId: null,
    saleId: null,
    status,
    updatedAt: "2026-11-10T12:00:00.000Z",
    version: 1,
    voidedAt: status === "voided" ? "2026-11-11T12:00:00.000Z" : null,
  };
}

function rule(): ExpenseRuleReadModel {
  return {
    amount: "10.00",
    categoryGroup: "operational",
    categoryName: "Frete",
    description: "Aluguel",
    endsOn: null,
    frequency: "monthly",
    id: RENT_RULE,
    nextOccurrenceOn: "2026-12-05",
    payee: null,
    startsOn: "2026-01-05",
    status: "active",
    version: 3,
  } as unknown as ExpenseRuleReadModel;
}

function listAnswer(rows: ExpenseReadModel[]) {
  return {
    count: rows.length,
    expenses: rows,
    nextCursor: null,
    total: "20.00",
    totalsByCategory: [
      {
        categoryArchived: false,
        categoryId: FRETE,
        categoryName: "Frete",
        count: rows.length,
        total: "20.00",
      },
    ],
  };
}

type User = ReturnType<typeof userEvent.setup>;

function renderPage() {
  return render(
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
}

async function fillNewExpense(user: User) {
  await user.click(screen.getByRole("button", { name: "Nova despesa" }));
  await user.type(await screen.findByLabelText("Valor"), "42,00");
  await user.type(screen.getByLabelText("Descrição"), "Caixas de papelão");
  await user.click(screen.getByRole("combobox", { name: "Categoria" }));
  await user.click(await screen.findByRole("option", { name: FRETE_OPTION }));
}

async function submitNewExpense(user: User) {
  await user.click(
    await screen.findByRole("button", { name: "Registrar despesa" })
  );
}

async function voidFirst(user: User) {
  await user.click(
    await screen.findByRole("button", { name: "Mais ações para Despesa 1" })
  );
  await user.click(
    await screen.findByRole("menuitem", { name: "Anular despesa Despesa 1" })
  );
}

async function restoreFirst(user: User) {
  await user.click(
    await screen.findByRole("button", { name: "Reativar despesa Despesa 1" })
  );
}

async function createCategory(user: User) {
  await user.click(screen.getByRole("tab", { name: "Categorias" }));
  await user.click(
    await screen.findByRole("button", { name: "Nova categoria" })
  );
  await user.type(
    await screen.findByLabelText("Nome da categoria"),
    "Embalagem"
  );
  await user.click(
    await screen.findByRole("button", { name: "Adicionar categoria" })
  );
}

async function saveRule(user: User) {
  await user.click(screen.getByRole("tab", { name: "Recorrentes" }));
  await user.click(
    await screen.findByRole("button", {
      name: "Editar despesa recorrente Aluguel",
    })
  );
  await user.click(
    await screen.findByRole("button", { name: "Salvar alterações" })
  );
}

const text = () => document.body.textContent ?? "";
const listReads = () => api.list.mock.calls.length;

async function settled(reads: number) {
  await waitFor(() => expect(listReads()).toBe(reads));
  await waitFor(() => expect(text()).toContain(CHANGE_FAULT_UNKNOWN));
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  window.history.replaceState(null, "", "/expenses");
  for (const mock of Object.values(api)) {
    mock.mockReset();
  }
  api.list.mockResolvedValue(listAnswer([expense(1), expense(2)]));
  api.listCategories.mockResolvedValue({ categories: [category()] });
  api.listRules.mockResolvedValue({ rules: [rule()] });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("criar despesa sem saber se foi salva", () => {
  it("sem conexão: relê a lista uma vez, mantém o formulário com o digitado e não reenvia", async () => {
    api.create.mockRejectedValue(noAnswer());
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Despesa 1");
    expect(listReads()).toBe(1);

    await fillNewExpense(user);
    await submitNewExpense(user);

    await settled(2);
    expect(api.create).toHaveBeenCalledTimes(1);
    expect((screen.getByLabelText("Descrição") as HTMLInputElement).value).toBe(
      "Caixas de papelão"
    );
    expect((screen.getByLabelText("Valor") as HTMLInputElement).value).toBe(
      "42,00"
    );
    expect(text()).not.toContain("Despesa registrada.");
    expect(listReads()).toBe(2);
    expect(api.create).toHaveBeenCalledTimes(1);
  });

  it.each([500, 502, 504])(
    "com %i: a mesma releitura e o formulário aberto",
    async (status) => {
      api.create.mockRejectedValue(serverFault(status));
      const user = userEvent.setup();
      renderPage();
      await screen.findByText("Despesa 1");

      await fillNewExpense(user);
      await submitNewExpense(user);

      await settled(2);
      expect(screen.getByLabelText("Descrição")).toBeTruthy();
      expect(api.create).toHaveBeenCalledTimes(1);
    }
  );

  it("com 400: a lista não é relida e o formulário fica com a frase de hoje", async () => {
    api.create.mockRejectedValue(badRequest());
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Despesa 1");

    await fillNewExpense(user);
    await submitNewExpense(user);

    await waitFor(() =>
      expect(text()).toContain("Confira o valor, a descrição e a data")
    );
    expect(listReads()).toBe(1);
    expect(text()).not.toContain(CHANGE_FAULT_UNKNOWN);
  });

  it("a releitura que falha mantém as linhas e o aviso da escrita", async () => {
    api.create.mockRejectedValue(noAnswer());
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Despesa 1");
    api.list.mockRejectedValue(new Error("leitura falhou"));

    await fillNewExpense(user);
    await submitNewExpense(user);

    await waitFor(() => expect(listReads()).toBe(2));
    await waitFor(() => expect(text()).toContain(READ_FAILED_TEXT));
    expect(text()).toContain(CHANGE_FAULT_UNKNOWN);
    expect(screen.getByText("Despesa 1")).toBeTruthy();
  });
});

describe("anular e restaurar sem saber se valeu", () => {
  it("anular sem conexão relê a lista uma vez e mostra a frase da dúvida", async () => {
    api.void.mockRejectedValue(noAnswer());
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Despesa 1");

    await voidFirst(user);

    await settled(2);
    expect(api.void).toHaveBeenCalledTimes(1);
    expect(text()).not.toContain("anulada.");
  });

  it("anular com 502 relê a lista", async () => {
    api.void.mockRejectedValue(serverFault(502));
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Despesa 1");

    await voidFirst(user);

    await settled(2);
  });

  it("restaurar com 500 relê a lista e não diz que reativou", async () => {
    api.restore.mockRejectedValue(serverFault(500));
    api.list.mockResolvedValue(listAnswer([expense(1, "voided")]));
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Despesa 1");

    await restoreFirst(user);

    await settled(2);
    expect(api.restore).toHaveBeenCalledTimes(1);
    expect(text()).not.toContain("Despesa reativada.");
  });

  it("anular com 400 não relê a lista", async () => {
    api.void.mockRejectedValue(badRequest());
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Despesa 1");

    await voidFirst(user);

    await waitFor(() => expect(api.void).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy());
    expect(listReads()).toBe(1);
  });
});

describe("recorrente e categoria de despesa em dúvida", () => {
  it("categoria nova sem conexão: formulário aberto, sem sucesso e sem releitura da lista", async () => {
    api.createCategory.mockRejectedValue(noAnswer());
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Despesa 1");

    await createCategory(user);

    await waitFor(() => expect(text()).toContain(CHANGE_FAULT_UNKNOWN));
    expect(
      (screen.getByLabelText("Nome da categoria") as HTMLInputElement).value
    ).toBe("Embalagem");
    expect(text()).not.toContain("adicionada.");
    expect(api.createCategory).toHaveBeenCalledTimes(1);
    expect(listReads()).toBe(1);
  });

  it("recorrente salva com 502: formulário aberto e sem sucesso", async () => {
    api.updateRule.mockRejectedValue(serverFault(502));
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Despesa 1");

    await saveRule(user);

    await waitFor(() => expect(text()).toContain(CHANGE_FAULT_UNKNOWN));
    expect(
      screen.getByRole("button", { name: "Salvar alterações" })
    ).toBeTruthy();
    expect(text()).not.toContain("Recorrente atualizada.");
    expect(api.updateRule).toHaveBeenCalledTimes(1);
    expect(listReads()).toBe(1);
  });
});
