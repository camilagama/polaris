// @vitest-environment happy-dom
import type { ExpenseReadModel } from "@polaris/contracts";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { REGISTRY_LIST_WIDTH } from "../catalog/screen-parts";
import { ExpenseList } from "./expense-list";
import type { ExpenseFilters, ExpenseListState } from "./use-expense-list";

vi.mock("../lib/browser-connection", () => ({
  useConnectionOnline: () => true,
}));

const filters: ExpenseFilters = {
  categoryId: "",
  month: "2026-10",
  status: "active",
};
const expense: ExpenseReadModel = {
  amount: "800.00",
  categoryGroup: "operational",
  categoryId: "c1",
  categoryName: "Aluguel",
  competenceOn: "2026-10-01",
  createdAt: "2026-10-14T12:00:00.000Z",
  description: "Aluguel",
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
const base: ExpenseListState = {
  count: 0,
  error: null,
  expenses: [],
  isLoading: false,
  isLoadingMore: false,
  nextCursor: null,
  total: "0.00",
};
const STATES: Record<string, ExpenseListState> = {
  carregando: { ...base, isLoading: true },
  linhas: { ...base, count: 1, expenses: [expense], total: "800.00" },
  vazio: base,
};

const noop = () => undefined;

afterEach(cleanup);

describe("a moldura da lista Despesas do período", () => {
  for (const [name, state] of Object.entries(STATES)) {
    it(`tem a largura das listas de cadastro (56 rem) no estado ${name}`, () => {
      const { container } = render(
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
      const frame = container.querySelector("[data-list-block]");
      expect(REGISTRY_LIST_WIDTH).toBe("max-w-4xl");
      expect(frame).not.toBeNull();
      expect(frame?.classList.contains(REGISTRY_LIST_WIDTH)).toBe(true);
    });
  }
});
