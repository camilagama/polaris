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
  list: vi.fn(),
  listCategories: vi.fn(),
  listRules: vi.fn(),
  update: vi.fn(),
  updateRule: vi.fn(),
  void: vi.fn(),
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: { expense: api },
}));

vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: (signal: AbortSignal) => Promise<unknown>) =>
    read(new AbortController().signal),
}));

import {
  rememberPreviousWindow,
  reusablePreviousWindow,
} from "../home/previous-window-copy";
import { StaticOrganizationProvider } from "../lib/current-organization";
import {
  clearPeriodSummaryCaches,
  type StoredPeriodSummary,
} from "../lib/period-summary-cache";
import { periodSummaryStaleVersion } from "../lib/period-summary-stale";
import { ExpensesPage } from "./expenses-page";

vi.setConfig({ testTimeout: 20_000 });
configure({ asyncUtilTimeout: 10_000 });

const organizationId = "org_1";
const NOW = new Date("2026-11-15T15:00:00.000Z");
const ZONE = "America/Sao_Paulo";
/** The days before the open month, the ones the Início keeps instead of reading again. */
const BEFORE = { from: "2026-10-01", to: "2026-10-31" };
const FRETE = "f0000000-0000-4000-8000-000000000001";
const COMPETENCE_BUTTON = /^Data de competência,/;
const NOVEMBER_DAY_NAME = "terça-feira, 10 de novembro de 2026";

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

/** An expense of October: a day the kept copy covers. */
const expense: ExpenseReadModel = {
  amount: "10.00",
  categoryGroup: "operational",
  categoryId: FRETE,
  categoryName: "Frete",
  competenceOn: "2026-10-10",
  createdAt: "2026-10-10T12:00:00.000Z",
  description: "Caixas",
  id: "e0000001-0000-4000-8000-000000000000",
  organizationId,
  payee: null,
  recurringRuleId: null,
  saleId: null,
  status: "active",
  updatedAt: "2026-10-10T12:00:00.000Z",
  version: 1,
  voidedAt: null,
};

const rule = {
  amount: "10.00",
  categoryGroup: "operational",
  categoryName: "Frete",
  description: "Aluguel",
  endsOn: null,
  frequency: "monthly",
  id: "b0000000-0000-4000-8000-000000000001",
  nextOccurrenceOn: "2026-12-05",
  payee: null,
  startsOn: "2026-01-05",
  status: "active",
  version: 3,
} as unknown as ExpenseRuleReadModel;

const serverFault = () =>
  Object.assign(new Error("status 502"), {
    code: "BAD_GATEWAY",
    status: 502,
  });

/** What the Início had read of the days before the month; the zeros are enough for the copy to be a valid one. */
function keptSummary(): StoredPeriodSummary {
  const money = "0.00";
  return {
    cards: {
      items: 0,
      marginPercent: money,
      netSales: money,
      operatingResult: money,
      salesCount: 0,
      ticket: money,
    },
    chain: {
      anticipationFees: money,
      cogs: money,
      commercialSurcharges: money,
      contributionMargin: money,
      discounts: money,
      estimatedOperatingResult: money,
      grossProfit: money,
      grossSales: money,
      linkedExpenses: money,
      netSales: money,
      operatingExpenses: money,
      processingFees: money,
      returns: money,
    },
    daily: Array.from({ length: 31 }, (_, index) => ({
      date: `2026-10-${String(index + 1).padStart(2, "0")}`,
      netSales: money,
      salesCount: 0,
    })),
    generatedAt: NOW.toISOString(),
    period: BEFORE,
    quality: {
      anticipationFeesUnknown: 0,
      itemLines: 0,
      itemLinesWithUnknownCost: 0,
      level: "complete",
      linkedExpenses: 0,
      missing: [],
      operatingExpenses: 0,
      processingFeesUnknown: 0,
      salesCount: 0,
    },
  };
}

const keptCopy = () =>
  reusablePreviousWindow(null, organizationId, BEFORE, "2026-11-15", ZONE);

type User = ReturnType<typeof userEvent.setup>;

function renderPage() {
  render(
    <StaticOrganizationProvider
      organization={{
        id: organizationId,
        name: "Loja do teste",
        role: "owner",
        timezone: ZONE,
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

async function moveToNovember(user: User) {
  await user.click(
    await screen.findByRole("button", { name: "Editar despesa Caixas" })
  );
  await user.click(
    await screen.findByRole("button", { name: COMPETENCE_BUTTON })
  );
  await user.click(await screen.findByRole("button", { name: "Próximo mês" }));
  await user.click(
    await screen.findByRole("button", { name: NOVEMBER_DAY_NAME })
  );
  await user.click(
    await screen.findByRole("button", { name: "Salvar alterações" })
  );
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  window.history.replaceState(null, "", "/expenses");
  window.localStorage.clear();
  clearPeriodSummaryCaches(null);
  for (const mock of Object.values(api)) {
    mock.mockReset();
  }
  api.list.mockResolvedValue({
    count: 1,
    expenses: [expense],
    nextCursor: null,
    total: "10.00",
    totalsByCategory: [],
  });
  api.listCategories.mockResolvedValue({ categories: [category] });
  api.listRules.mockResolvedValue({ rules: [rule] });
  api.update.mockResolvedValue({});
  api.updateRule.mockResolvedValue({ rule });
  api.void.mockResolvedValue({ changed: true, expense });
  rememberPreviousWindow(organizationId, keptSummary());
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("o Início deixa de usar a cópia dos dias antes do mês", () => {
  it.each([
    ["gravada", () => api.void.mockResolvedValue({ changed: true, expense })],
    ["sem saber se valeu", () => api.void.mockRejectedValue(serverFault())],
  ])("depois de anular uma despesa deles, %s", async (_label, answer) => {
    answer();
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Caixas");
    expect(keptCopy()).not.toBeNull();

    await voidTheRow(user);

    await waitFor(() => expect(keptCopy()).toBeNull());
  });

  it.each([
    ["gravada", () => api.update.mockResolvedValue({})],
    ["sem saber se valeu", () => api.update.mockRejectedValue(serverFault())],
  ])(
    "depois de levar uma despesa deles para este mês, %s",
    async (_label, answer) => {
      answer();
      const user = userEvent.setup();
      renderPage();
      await screen.findByText("Caixas");
      expect(keptCopy()).not.toBeNull();

      await moveToNovember(user);

      await waitFor(() => expect(api.update).toHaveBeenCalledTimes(1));
      expect(api.update).toHaveBeenCalledWith(
        expect.objectContaining({ competenceOn: "2026-11-10" })
      );
      await waitFor(() => expect(keptCopy()).toBeNull());
    }
  );
});

it("depois de mudar uma despesa recorrente, o Início também lê de novo os dias antes do mês", async () => {
  const user = userEvent.setup();
  renderPage();
  await screen.findByText("Caixas");
  expect(keptCopy()).not.toBeNull();

  await user.click(screen.getByRole("tab", { name: "Recorrentes" }));
  await user.click(
    await screen.findByRole("button", {
      name: "Editar despesa recorrente Aluguel",
    })
  );
  await user.click(
    await screen.findByRole("button", { name: "Salvar alterações" })
  );

  await waitFor(() => expect(keptCopy()).toBeNull());
});

describe("o Resultado sabe que precisa ler de novo", () => {
  it("depois de salvar uma despesa", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Caixas");
    const before = periodSummaryStaleVersion();

    await moveToNovember(user);

    await screen.findByText("Despesa atualizada.");
    expect(periodSummaryStaleVersion()).toBeGreaterThan(before);
  });

  it("depois de mudar uma despesa recorrente", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Caixas");
    const before = periodSummaryStaleVersion();

    await user.click(screen.getByRole("tab", { name: "Recorrentes" }));
    await user.click(
      await screen.findByRole("button", {
        name: "Editar despesa recorrente Aluguel",
      })
    );
    await user.click(
      await screen.findByRole("button", { name: "Salvar alterações" })
    );

    await waitFor(() =>
      expect(periodSummaryStaleVersion()).toBeGreaterThan(before)
    );
  });
});
