// @vitest-environment happy-dom
import type { ExpenseCategoryReadModel } from "@polaris/contracts";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * "Tentar novamente" of the three read notices of Despesas (the month's list, the categories and the recurring
 * expenses): the focus goes to the title when the notice leaves under the button that had it, and only then.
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
const RETRY = "Tentar novamente";
const MONTH_BUTTON = /^Mês de competência/;

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (reason: unknown) => void = () => undefined;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, reject, resolve };
}

const readFailed = () => new Error("leitura falhou");

const emptyList = {
  count: 0,
  expenses: [],
  nextCursor: null,
  total: "0.00",
  totalsByCategory: [],
};

function category(id: string, name: string): ExpenseCategoryReadModel {
  return {
    archivedAt: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    groupKey: "operational",
    id,
    name,
    organizationId,
    status: "active",
    systemKey: null,
    updatedAt: "2026-01-01T00:00:00.000Z",
    version: 1,
  };
}

const categoriesAnswer = {
  categories: [category("f0000000-0000-4000-8000-000000000001", "Frete")],
};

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
const retryButton = () => screen.findByRole("button", { name: RETRY });

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  window.history.replaceState(null, "", "/expenses");
  list.mockImplementation(() => Promise.resolve(emptyList));
  listCategories.mockImplementation(() => Promise.resolve(categoriesAnswer));
  listRules.mockImplementation(() => Promise.resolve({ rules: [] }));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe("a lista do mês em erro", () => {
  it("o toque em Tentar novamente leva o foco ao título, e ele fica lá quando a lista chega", async () => {
    list.mockImplementationOnce(() => Promise.reject(readFailed()));
    const again = deferred<typeof emptyList>();
    list.mockImplementationOnce(() => again.promise);
    const user = userEvent.setup();
    renderPage();

    const button = await retryButton();
    await user.click(button);

    await waitFor(() => {
      expect(screen.queryByRole("button", { name: RETRY })).toBeNull();
    });
    expect(document.activeElement).toBe(title());

    again.resolve(emptyList);
    await screen.findByText("Nenhuma despesa neste período.");
    expect(document.activeElement).toBe(title());
  });

  it("o foco fica no título quando a leitura falha de novo", async () => {
    list.mockImplementationOnce(() => Promise.reject(readFailed()));
    const again = deferred<typeof emptyList>();
    list.mockImplementationOnce(() => again.promise);
    const user = userEvent.setup();
    renderPage();

    await user.click(await retryButton());
    await waitFor(() => {
      expect(document.activeElement).toBe(title());
    });

    again.reject(readFailed());
    await retryButton();
    expect(document.activeElement).toBe(title());
  });

  it("quem já foi a outro controle fica nele", async () => {
    list.mockImplementationOnce(() => Promise.reject(readFailed()));
    const again = deferred<typeof emptyList>();
    list.mockImplementationOnce(() => again.promise);
    renderPage();

    const button = await retryButton();
    button.focus();
    const newExpense = screen.getByRole("button", { name: "Nova despesa" });
    newExpense.focus();
    fireEvent.click(button);

    await waitFor(() => {
      expect(screen.queryByRole("button", { name: RETRY })).toBeNull();
    });
    expect(document.activeElement).toBe(newExpense);
  });
});

describe("as categorias em erro", () => {
  it("o toque em Tentar novamente leva o foco ao título, e ele fica lá quando as categorias chegam", async () => {
    listCategories.mockImplementationOnce(() => Promise.reject(readFailed()));
    const again = deferred<typeof categoriesAnswer>();
    listCategories.mockImplementationOnce(() => again.promise);
    const user = userEvent.setup();
    renderPage();

    const button = await retryButton();
    await user.click(button);

    await waitFor(() => {
      expect(screen.queryByRole("button", { name: RETRY })).toBeNull();
    });
    expect(document.activeElement).toBe(title());

    again.resolve(categoriesAnswer);
    await waitFor(() => {
      expect(listCategories).toHaveBeenCalledTimes(2);
    });
    expect(document.activeElement).toBe(title());
  });

  it("o foco fica no título quando a leitura falha de novo", async () => {
    listCategories.mockImplementationOnce(() => Promise.reject(readFailed()));
    const again = deferred<typeof categoriesAnswer>();
    listCategories.mockImplementationOnce(() => again.promise);
    const user = userEvent.setup();
    renderPage();

    await user.click(await retryButton());
    await waitFor(() => {
      expect(document.activeElement).toBe(title());
    });

    again.reject(readFailed());
    await retryButton();
    expect(document.activeElement).toBe(title());
  });

  it("quem já foi a outro controle fica nele", async () => {
    listCategories.mockImplementationOnce(() => Promise.reject(readFailed()));
    const again = deferred<typeof categoriesAnswer>();
    listCategories.mockImplementationOnce(() => again.promise);
    renderPage();

    const button = await retryButton();
    button.focus();
    const newExpense = screen.getByRole("button", { name: "Nova despesa" });
    newExpense.focus();
    fireEvent.click(button);

    await waitFor(() => {
      expect(screen.queryByRole("button", { name: RETRY })).toBeNull();
    });
    expect(document.activeElement).toBe(newExpense);
  });
});

describe("as despesas recorrentes em erro", () => {
  async function openRecurring(user: ReturnType<typeof userEvent.setup>) {
    await user.click(screen.getByRole("tab", { name: "Recorrentes" }));
  }

  it("o toque em Tentar novamente leva o foco ao título, e ele fica lá quando as regras chegam", async () => {
    listRules.mockImplementationOnce(() => Promise.reject(readFailed()));
    const again = deferred<{ rules: never[] }>();
    listRules.mockImplementationOnce(() => again.promise);
    const user = userEvent.setup();
    renderPage();
    await openRecurring(user);

    const button = await retryButton();
    await user.click(button);

    await waitFor(() => {
      expect(screen.queryByRole("button", { name: RETRY })).toBeNull();
    });
    expect(document.activeElement).toBe(title());

    again.resolve({ rules: [] });
    await screen.findByText("Nenhuma despesa recorrente.");
    expect(document.activeElement).toBe(title());
  });

  it("o foco fica no título quando a leitura falha de novo", async () => {
    listRules.mockImplementationOnce(() => Promise.reject(readFailed()));
    const again = deferred<{ rules: never[] }>();
    listRules.mockImplementationOnce(() => again.promise);
    const user = userEvent.setup();
    renderPage();
    await openRecurring(user);

    await user.click(await retryButton());
    await waitFor(() => {
      expect(document.activeElement).toBe(title());
    });

    again.reject(readFailed());
    await retryButton();
    expect(document.activeElement).toBe(title());
  });

  it("quem já foi a outro controle fica nele", async () => {
    listRules.mockImplementationOnce(() => Promise.reject(readFailed()));
    const again = deferred<{ rules: never[] }>();
    listRules.mockImplementationOnce(() => again.promise);
    const user = userEvent.setup();
    renderPage();
    await openRecurring(user);

    const button = await retryButton();
    button.focus();
    const tab = screen.getByRole("tab", { name: "Recorrentes" });
    tab.focus();
    fireEvent.click(button);

    await waitFor(() => {
      expect(screen.queryByRole("button", { name: RETRY })).toBeNull();
    });
    expect(document.activeElement).toBe(tab);
  });
});

describe("sem aviso de erro, o foco não vai ao título", () => {
  it("abrir a tela, trocar o mês e trocar de aba deixam o foco onde está", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Nenhuma despesa neste período.");
    expect(document.activeElement).toBe(document.body);

    await user.click(screen.getByRole("button", { name: MONTH_BUTTON }));
    await user.click(
      await screen.findByRole("button", { name: "Out, outubro de 2026" })
    );
    await waitFor(() => {
      expect(list).toHaveBeenCalledTimes(2);
    });
    expect(document.activeElement).not.toBe(title());

    const tab = screen.getByRole("tab", { name: "Categorias" });
    await user.click(tab);
    expect(document.activeElement).toBe(tab);
    await user.click(screen.getByRole("tab", { name: "Recorrentes" }));
    expect(document.activeElement).not.toBe(title());
  });
});
