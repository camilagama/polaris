// @vitest-environment happy-dom
import type { ExpenseReadModel } from "@polaris/contracts";
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * "Carregar mais" of the month's list: the button keeps the focus while the next page is read, the focus goes to the
 * first control of the first new row when the rows arrive (only if it was still on the button), stays on the button
 * when the read fails and goes to the title when the button leaves with no new row.
 */

const list = vi.fn();
const listCategories = vi.fn();
const listRules = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    expense: {
      list: (input: unknown) => list(input),
      listCategories: (input: unknown) => listCategories(input),
      listRules: (input: unknown) => listRules(input),
    },
  },
}));

import { StaticOrganizationProvider } from "../lib/current-organization";
import { ExpensesPage } from "./expenses-page";

const NOW = new Date("2026-11-15T15:00:00.000Z");
const organizationId = "org_1";
const NARROW_QUERY = "not all and (min-width: 30rem)";

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (reason: unknown) => void = () => undefined;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, reject, resolve };
}

function expense(id: string, description: string): ExpenseReadModel {
  return {
    amount: "100.00",
    categoryGroup: "operational",
    categoryId: "c1",
    categoryName: "Aluguel",
    competenceOn: "2026-11-01",
    createdAt: "2026-11-02T12:00:00.000Z",
    description,
    id,
    organizationId,
    payee: null,
    recurringRuleId: null,
    saleId: null,
    status: "active",
    updatedAt: "2026-11-02T12:00:00.000Z",
    version: 1,
    voidedAt: null,
  };
}

function page(expenses: ExpenseReadModel[], nextCursor: string | null) {
  return {
    count: 3,
    expenses,
    nextCursor,
    total: "300.00",
    totalsByCategory: [],
  };
}

const firstPage = page([expense("e1", "Aluguel")], "page-2");
const nextRows = [expense("e2", "Energia"), expense("e3", "Internet")];

function stubWidth(narrow: boolean) {
  vi.stubGlobal(
    "matchMedia",
    vi.fn((media: string) => ({
      addEventListener: () => undefined,
      addListener: () => undefined,
      matches: narrow && media === NARROW_QUERY,
      media,
      removeEventListener: () => undefined,
      removeListener: () => undefined,
    }))
  );
}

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

const title = () => screen.getByRole("heading", { level: 1, name: "Despesas" });
const loadMore = () => screen.findByRole("button", { name: "Carregar mais" });

function rowOf(description: string): HTMLElement {
  const row = screen
    .getByRole("heading", { level: 3, name: description })
    .closest<HTMLElement>("[data-expense-id]");
  if (row === null) {
    throw new Error(`sem linha para ${description}`);
  }
  return row;
}

function firstControlOf(description: string): HTMLElement {
  const row = rowOf(description);
  const control = row.querySelector<HTMLElement>("button");
  if (control === null) {
    throw new Error(`sem controle na linha ${description}`);
  }
  return control;
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  window.history.replaceState(null, "", "/expenses");
  stubWidth(false);
  list.mockImplementationOnce(() => Promise.resolve(firstPage));
  listCategories.mockImplementation(() => Promise.resolve({ categories: [] }));
  listRules.mockImplementation(() => Promise.resolve({ rules: [] }));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("Carregar mais da lista de Despesas, o foco", () => {
  it("durante a leitura o botão segue com o foco, diz Carregando… e ignora o segundo toque", async () => {
    const more = deferred<ReturnType<typeof page>>();
    list.mockImplementationOnce(() => more.promise);
    const user = userEvent.setup();
    renderPage();

    const button = await loadMore();
    await user.click(button);

    const loading = await screen.findByRole("button", { name: "Carregando…" });
    expect(loading).toBe(button);
    expect(document.activeElement).toBe(button);
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect((button as HTMLButtonElement).disabled).toBe(false);

    await user.click(button);
    button.focus();
    await user.keyboard("{Enter}");
    expect(list).toHaveBeenCalledTimes(2);

    more.resolve(page(nextRows, "page-3"));
    await waitFor(() => {
      expect(screen.getByText("Energia")).toBeTruthy();
    });
  });

  it.each([
    ["na página do meio, na largura comum", "page-3", false],
    ["na última página, na largura comum", null, false],
    ["na página do meio, na largura estreita", "page-3", true],
    ["na última página, na largura estreita", null, true],
  ])(
    "%s, o foco vai ao primeiro controle da primeira linha nova",
    async (_name, cursor, narrow) => {
      stubWidth(narrow);
      const more = deferred<ReturnType<typeof page>>();
      list.mockImplementationOnce(() => more.promise);
      const user = userEvent.setup();
      renderPage();

      await user.click(await loadMore());
      more.resolve(page(nextRows, cursor));

      await waitFor(() => {
        expect(document.activeElement).toBe(firstControlOf("Energia"));
      });
      const control = firstControlOf("Energia");
      expect(
        narrow
          ? control.hasAttribute("data-expense-menu")
          : control.hasAttribute("data-expense-edit")
      ).toBe(true);
      expect(
        within(rowOf("Energia")).getAllByRole("button").length
      ).toBeGreaterThan(0);
    }
  );

  it("quem levou o foco a outro controle durante a leitura fica nele", async () => {
    const more = deferred<ReturnType<typeof page>>();
    list.mockImplementationOnce(() => more.promise);
    const user = userEvent.setup();
    renderPage();

    await user.click(await loadMore());
    const newExpense = screen.getByRole("button", { name: "Nova despesa" });
    newExpense.focus();
    more.resolve(page(nextRows, null));

    await waitFor(() => {
      expect(screen.getByText("Energia")).toBeTruthy();
    });
    expect(document.activeElement).toBe(newExpense);
  });

  it("se a leitura falha, o foco fica no botão, que volta a Carregar mais", async () => {
    const more = deferred<ReturnType<typeof page>>();
    list.mockImplementationOnce(() => more.promise);
    const user = userEvent.setup();
    renderPage();

    const button = await loadMore();
    await user.click(button);
    more.reject(new Error("leitura falhou"));

    await screen.findByRole("button", { name: "Tentar novamente" });
    const again = screen.getByRole("button", { name: "Carregar mais" });
    expect(again).toBe(button);
    expect(document.activeElement).toBe(button);
    expect(button.hasAttribute("aria-disabled")).toBe(false);
  });

  it("a página nova sem linha tira o botão e o foco vai ao título", async () => {
    const more = deferred<ReturnType<typeof page>>();
    list.mockImplementationOnce(() => more.promise);
    const user = userEvent.setup();
    renderPage();

    await user.click(await loadMore());
    more.resolve(page([], null));

    await waitFor(() => {
      expect(document.activeElement).toBe(title());
    });
    expect(screen.queryByRole("button", { name: "Carregar mais" })).toBeNull();
  });
});
