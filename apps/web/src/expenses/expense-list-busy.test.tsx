// @vitest-environment happy-dom
import type { ExpenseReadModel } from "@polaris/contracts";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ExpenseList } from "./expense-list";
import type { ExpenseFilters, ExpenseListState } from "./use-expense-list";

vi.mock("../lib/browser-connection", () => ({
  useConnectionOnline: () => true,
}));

const expense: ExpenseReadModel = {
  amount: "1500.50",
  categoryGroup: "operational",
  categoryId: "c1",
  categoryName: "Aluguel",
  competenceOn: "2026-10-01",
  createdAt: "2026-10-14T12:00:00.000Z",
  description: "Aluguel de outubro",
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
const filters: ExpenseFilters = {
  categoryId: "",
  month: "2026-10",
  status: "active",
};
const baseState: ExpenseListState = {
  count: 1,
  error: null,
  expenses: [expense],
  isLoading: false,
  isLoadingMore: false,
  nextCursor: "page-2",
  total: "1500.50",
};
const noop = () => undefined;
const RETRY = /Tentar novamente/;

function renderList(
  state: Partial<ExpenseListState> = {},
  busyKey: string | null = null
) {
  render(
    <ExpenseList
      busyKey={busyKey}
      filters={filters}
      onClearFilters={noop}
      onEdit={noop}
      onLoadMore={noop}
      onRestore={noop}
      onRetry={noop}
      onVoid={noop}
      state={{ ...baseState, ...state }}
    />
  );
}

function isOff(button: HTMLElement): boolean {
  return (button as HTMLButtonElement).disabled;
}

describe("a lista de Despesas: os botões de baixo esperam a leitura e o comando em curso", () => {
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

  it("parada, a lista deixa Carregar mais ligado", () => {
    renderList();
    expect(isOff(screen.getByRole("button", { name: "Carregar mais" }))).toBe(
      false
    );
  });

  it("lendo a página seguinte, o botão diz Carregando… e fica desligado", () => {
    renderList({ isLoadingMore: true });
    const button = screen.getByRole("button", { name: "Carregando…" });
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(isOff(button)).toBe(false);
  });

  it("com um Anular em curso, Carregar mais fica desligado", () => {
    renderList({}, "void:e1");
    expect(isOff(screen.getByRole("button", { name: "Carregar mais" }))).toBe(
      true
    );
  });

  it("com o erro de leitura e nada em curso, Tentar novamente fica ligado", () => {
    renderList({ error: "A lista não pôde ser lida." });
    expect(isOff(screen.getByRole("button", { name: RETRY }))).toBe(false);
  });

  it("com o erro de leitura sobre linhas já lidas, Tentar novamente espera a releitura", () => {
    renderList({ error: "A lista não pôde ser lida.", isLoading: true });
    const retry = screen.getByRole("button", { name: RETRY });
    expect(retry.getAttribute("aria-disabled")).toBe("true");
    expect(isOff(retry)).toBe(false);
  });

  it("com o erro de leitura sobre linhas já lidas, Tentar novamente espera a página seguinte", () => {
    renderList({ error: "A lista não pôde ser lida.", isLoadingMore: true });
    const retry = screen.getByRole("button", { name: RETRY });
    expect(retry.getAttribute("aria-disabled")).toBe("true");
    expect(isOff(retry)).toBe(false);
  });
});
