// @vitest-environment happy-dom
import type {
  ExpenseCategoryReadModel,
  ExpenseReadModel,
} from "@polaris/contracts";
import { cleanup, configure, render, screen } from "@testing-library/react";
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

import { StaticOrganizationProvider } from "../lib/current-organization";
import { NOTHING_CHANGED_TEXT } from "../lib/nothing-changed-text";
import { ExpensesPage } from "./expenses-page";

vi.setConfig({ testTimeout: 20_000 });
configure({ asyncUtilTimeout: 10_000 });

const organizationId = "org_1";
const NOW = new Date("2026-11-15T15:00:00.000Z");
const ALUGUEL = "f0000000-0000-4000-8000-000000000001";
const RULE = "a0000000-0000-4000-8000-000000000001";

const VOIDED =
  "Despesa “Internet” anulada. Só esta: para parar as próximas, pause em Recorrentes.";

const category: ExpenseCategoryReadModel = {
  archivedAt: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  groupKey: "operational",
  id: ALUGUEL,
  name: "Aluguel",
  organizationId,
  status: "active",
  systemKey: null,
  updatedAt: "2026-01-01T00:00:00.000Z",
  version: 1,
};

function occurrence(
  competenceOn = "2026-11-10",
  status: "active" | "voided" = "active"
): ExpenseReadModel {
  return {
    amount: "99.90",
    categoryGroup: "operational",
    categoryId: ALUGUEL,
    categoryName: "Aluguel",
    competenceOn,
    createdAt: "2026-11-10T12:00:00.000Z",
    description: "Internet",
    id: "e0000001-0000-4000-8000-000000000000",
    organizationId,
    payee: null,
    recurringRuleId: RULE,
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
    total: "99.90",
    totalsByCategory: [],
  };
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
    await screen.findByRole("button", { name: "Mais ações para Internet" })
  );
  await user.click(
    await screen.findByRole("menuitem", { name: "Anular despesa Internet" })
  );
}

async function renameAndSave(user: User) {
  await user.click(
    await screen.findByRole("button", { name: "Editar despesa Internet" })
  );
  await user.type(await screen.findByLabelText("Descrição"), " da loja");
  await user.click(screen.getByRole("button", { name: "Salvar alterações" }));
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  window.history.replaceState(null, "", "/expenses");
  for (const mock of Object.values(api)) {
    mock.mockReset();
  }
  api.list.mockResolvedValue(answer(occurrence()));
  api.listCategories.mockResolvedValue({ categories: [category] });
  api.void.mockResolvedValue({
    changed: true,
    expense: { ...occurrence("2026-11-10", "voided"), version: 2 },
  });
  api.restore.mockResolvedValue({});
  api.update.mockResolvedValue({});
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("o aviso de uma ocorrência de despesa recorrente diz que foi só aquela", () => {
  it("ao anular, e o Desfazer devolve a ocorrência", async () => {
    const user = userEvent.setup();
    renderPage();

    await voidTheRow(user);

    expect((await screen.findByText(VOIDED)).textContent).toBe(
      `${VOIDED}Desfazer`
    );
    await user.click(screen.getByRole("button", { name: "Desfazer" }));
    await screen.findByText("Despesa reativada.");
    expect(api.restore).toHaveBeenCalledExactlyOnceWith({
      expectedVersion: 2,
      id: occurrence().id,
      organizationId,
    });
  });

  it.each([
    [
      "no mês em tela",
      "2026-11-10",
      "Despesa atualizada. Só esta mudou. Para as próximas, edite em Recorrentes.",
    ],
    [
      "de outro mês",
      "2026-10-10",
      "Despesa atualizada. Ela pertence a outubro de 2026, que não é o mês exibido. Só esta mudou. Para as próximas, edite em Recorrentes.",
    ],
  ])("ao editar uma %s", async (_label, competenceOn, sentence) => {
    api.list.mockResolvedValue(answer(occurrence(competenceOn)));
    const user = userEvent.setup();
    renderPage();

    await renameAndSave(user);

    expect((await screen.findByText(sentence)).textContent).toBe(sentence);
  });

  it("sem nada a mudar, o aviso continua o de sempre", async () => {
    api.update.mockResolvedValue({ changed: false });
    const user = userEvent.setup();
    renderPage();

    await renameAndSave(user);

    expect((await screen.findByText(NOTHING_CHANGED_TEXT)).textContent).toBe(
      NOTHING_CHANGED_TEXT
    );
  });
});
