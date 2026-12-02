// @vitest-environment happy-dom
import type { ExpenseReadModel } from "@polaris/contracts";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ExpenseList } from "./expense-list";
import type { ExpenseFilters, ExpenseListState } from "./use-expense-list";

vi.mock("../lib/browser-connection", () => ({
  useConnectionOnline: () => true,
}));

const NAME = "Aluguel de outubro";
const filters: ExpenseFilters = {
  categoryId: "",
  month: "2026-10",
  status: "active",
};
const expense: ExpenseReadModel = {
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
const state: ExpenseListState = {
  count: 1,
  error: null,
  expenses: [expense],
  isLoading: false,
  isLoadingMore: false,
  nextCursor: null,
  total: "1500.50",
};

function mockWidth(narrow: boolean) {
  vi.stubGlobal(
    "matchMedia",
    vi.fn((media: string) => ({
      addEventListener: () => undefined,
      matches: narrow && media === "not all and (min-width: 30rem)",
      media,
      removeEventListener: () => undefined,
    }))
  );
}

const noop = () => undefined;

function renderList(onEdit: (e: ExpenseReadModel) => void) {
  render(
    <ExpenseList
      busyKey={null}
      filters={filters}
      onClearFilters={noop}
      onEdit={onEdit}
      onLoadMore={noop}
      onRestore={noop}
      onRetry={noop}
      onVoid={noop}
      state={state}
    />
  );
}

describe("a linha de uma despesa abaixo de 30 rem", () => {
  beforeEach(() => {
    mockWidth(true);
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("não desenha o botão Editar: ele é o primeiro item do menu, antes de Anular", async () => {
    const onEdit = vi.fn();
    const user = userEvent.setup();
    renderList(onEdit);
    expect(
      screen.queryByRole("button", { name: `Editar despesa ${NAME}` })
    ).toBeNull();
    await user.click(
      screen.getByRole("button", { name: `Mais ações para ${NAME}` })
    );
    const items = screen.getAllByRole("menuitem");
    expect(items.map((item) => item.textContent)).toEqual(["Editar", "Anular"]);
    await user.click(items[0] as HTMLElement);
    expect(onEdit).toHaveBeenCalledWith(expense);
  });
});

describe("a linha de uma despesa a partir de 30 rem", () => {
  beforeEach(() => {
    mockWidth(false);
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("mantém o botão Editar e o menu só com Anular", async () => {
    const user = userEvent.setup();
    renderList(vi.fn());
    expect(
      screen.getByRole("button", { name: `Editar despesa ${NAME}` })
    ).toBeTruthy();
    await user.click(
      screen.getByRole("button", { name: `Mais ações para ${NAME}` })
    );
    expect(
      screen.getAllByRole("menuitem").map((item) => item.textContent)
    ).toEqual(["Anular"]);
  });
});
