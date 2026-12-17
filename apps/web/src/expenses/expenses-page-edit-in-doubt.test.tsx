// @vitest-environment happy-dom
import type {
  ExpenseCategoryReadModel,
  ExpenseReadModel,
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
  list: vi.fn(),
  listCategories: vi.fn(),
  listRules: vi.fn(),
  markStale: vi.fn(),
  update: vi.fn(),
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    expense: {
      list: api.list,
      listCategories: api.listCategories,
      listRules: api.listRules,
      update: api.update,
    },
  },
}));

vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: (signal: AbortSignal) => Promise<unknown>) =>
    read(new AbortController().signal),
}));

vi.mock("../lib/period-summary-stale", () => ({
  markPeriodSummaryStale: api.markStale,
}));

import { StaticOrganizationProvider } from "../lib/current-organization";
import { CHANGE_FAULT_UNKNOWN } from "../lib/rpc-error";
import { ExpensesPage } from "./expenses-page";

vi.setConfig({ testTimeout: 20_000 });
configure({ asyncUtilTimeout: 10_000 });

const organizationId = "org_1";
const NOW = new Date("2026-11-15T15:00:00.000Z");
const FRETE = "f0000000-0000-4000-8000-000000000001";
const COMPETENCE_BUTTON = /^Data de competência,/;
const OCTOBER_DAY = "2026-10-10";
const OCTOBER_DAY_NAME = "sábado, 10 de outubro de 2026";
const NEW_DESCRIPTION = "Frete de outubro";

const noAnswer = () => new TypeError("Failed to fetch");
const badGateway = () =>
  Object.assign(new Error("status 502"), {
    code: "BAD_GATEWAY",
    status: 502,
  });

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

function expense(index: number): ExpenseReadModel {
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
    status: "active",
    updatedAt: "2026-11-10T12:00:00.000Z",
    version: 1,
    voidedAt: null,
  };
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

async function moveFirstToOctober(user: User) {
  await user.click(
    await screen.findByRole("button", { name: "Editar despesa Despesa 1" })
  );
  const description = await screen.findByLabelText("Descrição");
  await user.clear(description);
  await user.type(description, NEW_DESCRIPTION);
  await user.click(screen.getByRole("button", { name: COMPETENCE_BUTTON }));
  await user.click(await screen.findByRole("button", { name: "Mês anterior" }));
  await user.click(
    await screen.findByRole("button", { name: OCTOBER_DAY_NAME })
  );
  await user.click(
    await screen.findByRole("button", { name: "Salvar alterações" })
  );
}

const text = () => document.body.textContent ?? "";
const listReads = () => api.list.mock.calls.length;

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  window.history.replaceState(null, "", "/expenses");
  for (const mock of Object.values(api)) {
    mock.mockReset();
  }
  api.list.mockResolvedValue(listAnswer([expense(1), expense(2)]));
  api.listCategories.mockResolvedValue({ categories: [category()] });
  api.listRules.mockResolvedValue({ rules: [] });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("editar uma despesa sem saber se a gravação valeu", () => {
  it.each([
    ["recusada por 502", badGateway],
    ["com a conexão caída", noAnswer],
  ])(
    "trocar o mês, %s: a frase da dúvida, o digitado no formulário e uma releitura",
    async (_label, fault) => {
      api.update.mockRejectedValue(fault());
      const user = userEvent.setup();
      renderPage();
      await screen.findByText("Despesa 1");
      expect(listReads()).toBe(1);

      await moveFirstToOctober(user);

      await waitFor(() => expect(text()).toContain(CHANGE_FAULT_UNKNOWN));
      await waitFor(() => expect(listReads()).toBe(2));
      expect(
        (screen.getByLabelText("Descrição") as HTMLInputElement).value
      ).toBe(NEW_DESCRIPTION);
      expect(
        screen.getByRole("button", { name: COMPETENCE_BUTTON }).textContent
      ).toContain("10/10/2026");
      expect(text()).not.toContain("Despesa atualizada.");
      expect(api.update).toHaveBeenCalledTimes(1);
      expect(api.update).toHaveBeenCalledWith(
        expect.objectContaining({
          competenceOn: OCTOBER_DAY,
          description: NEW_DESCRIPTION,
          expectedVersion: 1,
          id: expense(1).id,
        })
      );
      expect(api.markStale).toHaveBeenCalledTimes(1);
      expect(listReads()).toBe(2);
    }
  );
});
