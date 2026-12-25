// @vitest-environment happy-dom
import type { ExpenseReadModel } from "@polaris/contracts";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ExpenseList } from "./expense-list";
import type { ExpenseFilters, ExpenseListState } from "./use-expense-list";

const connection = vi.hoisted(() => ({ online: true }));
vi.mock("../lib/browser-connection", () => ({
  useConnectionOnline: () => connection.online,
}));

const NAME = "Entrega do motoboy";
const REPEAT_NAME = `Lançar de novo a despesa ${NAME}`;
const TRIGGER_NAME = `Mais ações para ${NAME}`;
const filters: ExpenseFilters = {
  categoryId: "",
  month: "2026-10",
  status: "active",
};
const expense: ExpenseReadModel = {
  amount: "35.00",
  categoryGroup: "operational",
  categoryId: "c1",
  categoryName: "Frete",
  competenceOn: "2026-10-01",
  createdAt: "2026-10-14T12:00:00.000Z",
  description: NAME,
  id: "e1",
  organizationId: "org",
  payee: "Moto Já",
  recurringRuleId: null,
  saleId: null,
  status: "active",
  updatedAt: "2026-10-14T12:00:00.000Z",
  version: 1,
  voidedAt: null,
};

const noop = () => undefined;

function renderList(
  row: ExpenseReadModel,
  onRepeat: (expense: ExpenseReadModel) => void = noop
) {
  const state: ExpenseListState = {
    count: 1,
    error: null,
    expenses: [row],
    isLoading: false,
    isLoadingMore: false,
    nextCursor: null,
    total: row.amount,
  };
  render(
    <ExpenseList
      busyKey={null}
      filters={filters}
      onClearFilters={noop}
      onEdit={noop}
      onLoadMore={noop}
      onRepeat={onRepeat}
      onRestore={noop}
      onRetry={noop}
      onVoid={noop}
      state={state}
    />
  );
}

/** The items and separators of the open menu, in the order they are drawn. */
async function openMenu(): Promise<string[]> {
  await userEvent
    .setup()
    .click(screen.getByRole("button", { name: TRIGGER_NAME }));
  const menu = await screen.findByRole("menu");
  return Array.from(
    menu.querySelectorAll('[role="menuitem"], [role="separator"]'),
    (element) =>
      element.getAttribute("role") === "separator"
        ? "—"
        : (element.textContent ?? "")
  );
}

function mockNarrow() {
  vi.stubGlobal(
    "matchMedia",
    vi.fn((media: string) => ({
      addEventListener: () => undefined,
      matches: media === "not all and (min-width: 30rem)",
      media,
      removeEventListener: () => undefined,
    }))
  );
}

describe('"Lançar de novo" no menu da linha de uma despesa', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    connection.online = true;
  });

  it("é um item com o nome da despesa para o leitor de tela e entrega a linha", async () => {
    const onRepeat = vi.fn();
    renderList(expense, onRepeat);
    expect(await openMenu()).toEqual(["Lançar de novo", "—", "Anular"]);
    const item = screen.getByRole("menuitem", { name: REPEAT_NAME });
    expect(item.getAttribute("data-variant")).not.toBe("destructive");
    await userEvent.setup().click(item);
    expect(onRepeat).toHaveBeenCalledTimes(1);
    expect(onRepeat).toHaveBeenCalledWith(expense);
  });

  it("em tela estreita vem depois de Editar e antes do separador e de Anular", async () => {
    mockNarrow();
    renderList(expense);
    expect(await openMenu()).toEqual([
      "Editar",
      "Lançar de novo",
      "—",
      "Anular",
    ]);
  });

  it("sem conexão continua ligado: só abre o formulário, como o Editar", async () => {
    connection.online = false;
    const onRepeat = vi.fn();
    renderList(expense, onRepeat);
    await openMenu();
    const item = screen.getByRole("menuitem", { name: REPEAT_NAME });
    expect(item.getAttribute("aria-disabled")).toBeNull();
    await userEvent.setup().click(item);
    expect(onRepeat).toHaveBeenCalledWith(expense);
  });

  it.each([
    ["larga", false, ["Anular"]],
    ["estreita", true, ["Editar", "—", "Anular"]],
  ])(
    "não aparece na despesa criada por recorrência (tela %s)",
    async (_, narrow, items) => {
      if (narrow) {
        mockNarrow();
      }
      renderList({ ...expense, recurringRuleId: "r1" });
      expect(await openMenu()).toEqual(items);
    }
  );

  it("não aparece na despesa anulada, que só tem Reativar", () => {
    renderList({
      ...expense,
      status: "voided",
      voidedAt: "2026-10-15T12:00:00.000Z",
    });
    expect(screen.queryByRole("button", { name: TRIGGER_NAME })).toBeNull();
    expect(screen.queryByText("Lançar de novo")).toBeNull();
    screen.getByRole("button", { name: `Reativar despesa ${NAME}` });
  });
});
