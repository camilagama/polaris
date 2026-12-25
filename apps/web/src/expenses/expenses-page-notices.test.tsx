// @vitest-environment happy-dom
import type {
  ExpenseCategoryReadModel,
  ExpenseReadModel,
} from "@polaris/contracts";
import {
  act,
  cleanup,
  configure,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  list: vi.fn(),
  listCategories: vi.fn(),
  restore: vi.fn(),
  update: vi.fn(),
  void: vi.fn(),
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: { expense: api },
}));

vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: (signal: AbortSignal) => Promise<unknown>) =>
    read(new AbortController().signal),
}));

import { browserConnection } from "../lib/browser-connection";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { expenseErrorMessage } from "./expense-errors";
import { ExpensesPage } from "./expenses-page";

vi.setConfig({ testTimeout: 20_000 });
configure({ asyncUtilTimeout: 10_000 });

const organizationId = "org_1";
const NOW = new Date("2026-11-15T15:00:00.000Z");
const FRETE = "f0000000-0000-4000-8000-000000000001";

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

function expense(
  competenceOn = "2026-11-10",
  status: "active" | "voided" = "active"
): ExpenseReadModel {
  return {
    amount: "10.00",
    categoryGroup: "operational",
    categoryId: FRETE,
    categoryName: "Frete",
    competenceOn,
    createdAt: "2026-11-10T12:00:00.000Z",
    description: "Caixas",
    id: "e0000001-0000-4000-8000-000000000000",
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

function answer(row: ExpenseReadModel) {
  return {
    count: 1,
    expenses: [row],
    nextCursor: null,
    total: "10.00",
    totalsByCategory: [],
  };
}

const refused = () =>
  Object.assign(new Error("bad"), { code: "BAD_REQUEST", status: 400 });

const connection = { online: true };
const listeners = new Set<() => void>();

function goOffline() {
  act(() => {
    connection.online = false;
    for (const listener of listeners) {
      listener();
    }
  });
}

type User = ReturnType<typeof userEvent.setup>;

function renderPage() {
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
}

async function voidTheRow(user: User) {
  await user.click(
    await screen.findByRole("button", { name: "Mais ações para Caixas" })
  );
  await user.click(
    await screen.findByRole("menuitem", { name: "Anular despesa Caixas" })
  );
}

async function renameAndSave(user: User) {
  await user.click(
    await screen.findByRole("button", { name: "Editar despesa Caixas" })
  );
  await user.type(await screen.findByLabelText("Descrição"), " grandes");
  await user.click(screen.getByRole("button", { name: "Salvar alterações" }));
}

const undoLink = () => screen.queryByRole("button", { name: "Desfazer" });

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  window.history.replaceState(null, "", "/expenses");
  connection.online = true;
  listeners.clear();
  vi.spyOn(browserConnection, "isOnline").mockImplementation(
    () => connection.online
  );
  vi.spyOn(browserConnection, "subscribe").mockImplementation((listener) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  });
  for (const mock of Object.values(api)) {
    mock.mockReset();
  }
  api.list.mockResolvedValue(answer(expense()));
  api.listCategories.mockResolvedValue({ categories: [category] });
  api.void.mockResolvedValue({
    changed: true,
    expense: { ...expense("2026-11-10", "voided"), version: 2 },
  });
  api.restore.mockResolvedValue({});
  api.update.mockResolvedValue({});
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("o aviso depois de salvar e de reativar diz o mês da despesa", () => {
  it.each([
    ["do mês em tela", "2026-11-10", "Despesa atualizada."],
    [
      "de outro mês",
      "2026-10-10",
      "Despesa atualizada. Ela pertence a outubro de 2026, que não é o mês exibido.",
    ],
  ])("salvar uma despesa %s", async (_label, competenceOn, sentence) => {
    api.list.mockResolvedValue(answer(expense(competenceOn)));
    const user = userEvent.setup();
    renderPage();

    await renameAndSave(user);

    expect((await screen.findByText(sentence)).textContent).toBe(sentence);
  });

  it.each([
    ["do mês em tela", "2026-11-10", "Despesa reativada."],
    [
      "de outro mês",
      "2026-10-10",
      "Despesa reativada. Ela pertence a outubro de 2026, que não é o mês exibido.",
    ],
  ])("reativar uma despesa %s", async (_label, competenceOn, sentence) => {
    api.list.mockResolvedValue(answer(expense(competenceOn, "voided")));
    const user = userEvent.setup();
    renderPage();

    await user.click(
      await screen.findByRole("button", { name: "Reativar despesa Caixas" })
    );

    expect((await screen.findByText(sentence)).textContent).toBe(sentence);
  });
});

describe("o Desfazer da anulação", () => {
  it("não é oferecido quando a despesa já estava anulada", async () => {
    api.void.mockResolvedValue({
      changed: false,
      expense: expense("2026-11-10", "voided"),
    });
    const user = userEvent.setup();
    renderPage();

    await voidTheRow(user);

    await screen.findByText("Despesa “Caixas” anulada.");
    expect(undoLink()).toBeNull();
  });

  it("recusado, continua no aviso, que fica com o foco, para tentar de novo", async () => {
    api.restore.mockRejectedValue(refused());
    const user = userEvent.setup();
    renderPage();
    await voidTheRow(user);
    await screen.findByText("Despesa “Caixas” anulada.");

    await user.click(screen.getByRole("button", { name: "Desfazer" }));

    const refusal = expenseErrorMessage(refused(), "restore");
    await screen.findByText(refusal);
    expect(screen.queryByText("Despesa “Caixas” anulada.")).toBeNull();
    await waitFor(() => {
      expect(document.activeElement).not.toBe(document.body);
      expect(document.activeElement?.contains(undoLink())).toBe(true);
    });
  });

  it("fica desligado sem conexão", async () => {
    const user = userEvent.setup();
    renderPage();
    await voidTheRow(user);
    await screen.findByText("Despesa “Caixas” anulada.");
    expect(undoLink()?.getAttribute("aria-disabled")).toBeNull();

    goOffline();

    expect(undoLink()?.getAttribute("aria-disabled")).toBe("true");
  });
});
