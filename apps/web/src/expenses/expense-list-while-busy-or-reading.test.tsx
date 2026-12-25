// @vitest-environment happy-dom
import type { ExpenseReadModel } from "@polaris/contracts";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ExpenseList } from "./expense-list";
import type { ExpenseListState } from "./use-expense-list";

const connection = vi.hoisted(() => ({ online: true }));
vi.mock("../lib/browser-connection", () => ({
  useConnectionOnline: () => connection.online,
}));

const expense: ExpenseReadModel = {
  amount: "10.00",
  categoryGroup: "operational",
  categoryId: "c1",
  categoryName: "Frete",
  competenceOn: "2026-10-01",
  createdAt: "2026-10-14T12:00:00.000Z",
  description: "Caixas",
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
  ...expense,
  status: "voided",
  voidedAt: "2026-10-15T12:00:00.000Z",
};
const noop = () => undefined;

function renderList(
  state: Partial<ExpenseListState> = {},
  busyKey: string | null = null
) {
  render(
    <ExpenseList
      busyKey={busyKey}
      filters={{ categoryId: "", month: "2026-10", status: "active" }}
      onClearFilters={noop}
      onEdit={noop}
      onLoadMore={noop}
      onRestore={noop}
      onRetry={noop}
      onVoid={noop}
      state={{
        count: 3,
        error: null,
        expenses: [expense],
        isLoading: false,
        isLoadingMore: false,
        nextCursor: null,
        total: "77.00",
        ...state,
      }}
    />
  );
}

const isOff = (name: string) =>
  screen.getByRole<HTMLButtonElement>("button", { name }).disabled;
const text = () => document.body.textContent ?? "";

afterEach(() => {
  cleanup();
  connection.online = true;
});

describe("a lista de Despesas relida por cima das linhas", () => {
  it("mantém o total do período e a contagem, sem voltar ao Lendo…", () => {
    renderList({ isLoading: true });

    expect(text()).toContain("77,00");
    expect(screen.queryByText("Lendo…")).toBeNull();
    expect(screen.getByText("3 despesas")).toBeTruthy();
  });

  it("mantém o total das linhas em tela enquanto há mais páginas", () => {
    renderList({
      expenses: [expense, { ...expense, amount: "5.00", id: "e2" }],
      isLoading: true,
      nextCursor: "next",
    });

    expect(screen.getByText("2 despesas · há mais")).toBeTruthy();
    expect(text()).toContain("15,00");
  });
});

describe("os botões da linha enquanto outro comando corre", () => {
  it("Editar fica desligado", () => {
    renderList({}, "create");

    expect(isOff("Editar despesa Caixas")).toBe(true);
  });

  it("Reativar fica desligado", () => {
    renderList({ expenses: [voided] }, "create");

    expect(isOff("Reativar despesa Caixas")).toBe(true);
  });

  it("a linha que a releitura já traz anulada não diz mais Anulando…", () => {
    renderList({ expenses: [voided] }, "void:e1");

    expect(screen.getByText("Anulada")).toBeTruthy();
    expect(screen.queryByText("Anulando…")).toBeNull();
  });
});

describe("o menu da linha sem conexão", () => {
  it("tocar em Anular deixa o menu aberto, com o item e o motivo", async () => {
    connection.online = false;
    const user = userEvent.setup();
    renderList();
    const trigger = screen.getByRole("button", {
      name: "Mais ações para Caixas",
    });
    await user.click(trigger);
    const item = await screen.findByRole("menuitem", {
      name: "Anular despesa Caixas",
    });

    await user.click(item);

    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(item.getAttribute("aria-disabled")).toBe("true");
    expect(item.getAttribute("aria-describedby")).toBeTruthy();
  });
});
