// @vitest-environment happy-dom
import type { ExpenseReadModel } from "@polaris/contracts";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ExpenseList } from "./expense-list";
import type { ExpenseFilters, ExpenseListState } from "./use-expense-list";

vi.mock("../lib/browser-connection", () => ({
  useConnectionOnline: () => true,
}));

const NAME = "Aluguel de outubro";
const MUTED = "text-muted-foreground";
const STRUCK = "line-through";
const active: ExpenseReadModel = {
  amount: "1500.50",
  categoryGroup: "operational",
  categoryId: "c1",
  categoryName: "Aluguel",
  competenceOn: "2026-10-01",
  createdAt: "2026-10-14T12:00:00.000Z",
  description: NAME,
  id: "e1",
  organizationId: "org",
  payee: null,
  recurringRuleId: null,
  saleId: null,
  status: "active",
  updatedAt: "2026-10-14T12:00:00.000Z",
  version: 1,
  voidedAt: null,
};
const voided: ExpenseReadModel = {
  ...active,
  status: "voided",
  voidedAt: "2026-10-15T12:00:00.000Z",
};
const noop = () => undefined;

function renderList(expense: ExpenseReadModel) {
  const filters: ExpenseFilters = {
    categoryId: "",
    month: "2026-10",
    status: expense.status === "voided" ? "voided" : "active",
  };
  const state: ExpenseListState = {
    count: 1,
    error: null,
    expenses: [expense],
    isLoading: false,
    isLoadingMore: false,
    nextCursor: null,
    total: expense.amount,
  };
  render(
    <ExpenseList
      busyKey={null}
      filters={filters}
      onClearFilters={noop}
      onEdit={noop}
      onLoadMore={noop}
      onRestore={noop}
      onRetry={noop}
      onVoid={noop}
      state={state}
    />
  );
}

function amountLine(): HTMLElement {
  const line = document.querySelector<HTMLElement>(
    `[data-expense-id="${active.id}"] p.font-medium`
  );
  if (!line) {
    throw new Error("the amount line of the row is not drawn");
  }
  return line;
}

describe("a linha de uma despesa: só a anulada fica apagada e riscada", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "matchMedia",
      vi.fn((media: string) => ({
        addEventListener: noop,
        matches: false,
        media,
        removeEventListener: noop,
      }))
    );
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("a ativa mantém a descrição e o valor na cor de texto, sem risco", () => {
    renderList(active);
    expect(screen.getByText(NAME).className).not.toContain(MUTED);
    expect(amountLine().className).not.toContain(MUTED);
    expect(amountLine().className).not.toContain(STRUCK);
  });

  it("a anulada apaga a descrição e risca o valor", () => {
    renderList(voided);
    expect(screen.getByText(NAME).className).toContain(MUTED);
    expect(amountLine().className).toContain(MUTED);
    expect(amountLine().className).toContain(STRUCK);
  });
});
