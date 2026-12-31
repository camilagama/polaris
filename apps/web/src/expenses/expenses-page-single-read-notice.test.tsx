// @vitest-environment happy-dom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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

import { browserConnection } from "../lib/browser-connection";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { ExpensesPage } from "./expenses-page";

const RETRY = "Tentar novamente";
const CATEGORIES = "Não foi possível carregar as categorias.";

const emptyMonth = {
  count: 0,
  expenses: [],
  nextCursor: null,
  total: "0.00",
  totalsByCategory: [],
};

const oneExpense = {
  amount: "10.00",
  categoryGroup: "operational",
  categoryId: "f0000000-0000-4000-8000-000000000001",
  categoryName: "Frete",
  competenceOn: "2026-11-05",
  createdAt: "2026-11-05T12:00:00.000Z",
  description: "Frete da semana",
  id: "f0000000-0000-4000-8000-000000000101",
  organizationId: "org_1",
  payee: null,
  recurringRuleId: null,
  saleId: null,
  status: "active",
  updatedAt: "2026-11-05T12:00:00.000Z",
  version: 1,
  voidedAt: null,
};

const readFailed = () => Promise.reject(new Error("leitura falhou"));

function deferred<T>() {
  let reject: (reason: unknown) => void = () => undefined;
  const promise = new Promise<T>((_done, fail) => {
    reject = fail;
  });
  return { promise, reject };
}

const PARTS = [
  {
    address: "/expenses",
    answer: emptyMonth,
    empty: "Nenhuma despesa neste período.",
    notice: "Não foi possível carregar as despesas.",
    part: "Lançamentos",
    read: list,
  },
  {
    address: "/expenses?ver=recorrentes",
    answer: { rules: [] },
    empty: "Nenhuma despesa recorrente.",
    notice: "Não foi possível carregar as despesas recorrentes.",
    part: "Recorrentes",
    read: listRules,
  },
] as const;

function renderPage(address = "/expenses") {
  window.history.replaceState(null, "", address);
  return render(
    <StaticOrganizationProvider
      organization={{
        id: "org_1",
        name: "Loja do teste",
        role: "owner",
        timezone: "America/Sao_Paulo",
      }}
    >
      <ExpensesPage />
    </StaticOrganizationProvider>
  );
}

const alertTexts = () =>
  screen
    .queryAllByRole("alert")
    .map((alert) => alert.textContent?.replace(RETRY, "") ?? "");

const expectNotices = (...sentences: string[]) =>
  waitFor(() => expect(alertTexts()).toEqual(sentences));

const retryButton = () => screen.getByRole("button", { name: RETRY });
const title = () => screen.getByRole("heading", { level: 1, name: "Despesas" });
const tab = (name: string) => screen.getByRole("tab", { name });

beforeEach(() => {
  vi.useFakeTimers({
    now: new Date("2026-11-15T15:00:00.000Z"),
    toFake: ["Date"],
  });
  list.mockReset().mockResolvedValue(emptyMonth);
  listCategories.mockReset().mockResolvedValue({ categories: [] });
  listRules.mockReset().mockResolvedValue({ rules: [] });
  vi.spyOn(browserConnection, "mayRetryRead").mockReturnValue(false);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe.each(PARTS)(
  "Despesas, um aviso só em $part",
  ({ address, answer, empty, notice, read }) => {
    it("com as duas leituras em erro, só o aviso da aba aparece e o botão dele relê as duas", async () => {
      read.mockImplementation(readFailed);
      listCategories.mockImplementation(readFailed);
      const user = userEvent.setup();
      renderPage(address);
      await expectNotices(notice);

      read.mockResolvedValue(answer);
      listCategories.mockResolvedValue({ categories: [] });
      await user.click(retryButton());

      await screen.findByText(empty);
      await expectNotices();
      expect(read).toHaveBeenCalledTimes(2);
      expect(listCategories).toHaveBeenCalledTimes(2);
      expect(document.activeElement).toBe(title());
    });

    it("a aba lida e as categorias ainda em erro: o aviso das categorias aparece", async () => {
      read.mockImplementation(readFailed);
      listCategories.mockImplementation(readFailed);
      const user = userEvent.setup();
      renderPage(address);
      await expectNotices(notice);

      read.mockResolvedValue(answer);
      await user.click(retryButton());

      await screen.findByText(empty);
      await expectNotices(CATEGORIES);
      expect(document.activeElement).toBe(title());
    });

    it("só as categorias em erro: o aviso delas, e o botão relê só elas", async () => {
      listCategories.mockImplementation(readFailed);
      const user = userEvent.setup();
      renderPage(address);
      await screen.findByText(empty);
      await expectNotices(CATEGORIES);

      listCategories.mockResolvedValue({ categories: [] });
      await user.click(retryButton());

      await expectNotices();
      expect(read).toHaveBeenCalledTimes(1);
      expect(listCategories).toHaveBeenCalledTimes(2);
    });

    it("só a aba em erro: o botão não relê as categorias", async () => {
      read.mockImplementation(readFailed);
      const user = userEvent.setup();
      renderPage(address);
      await expectNotices(notice);

      read.mockResolvedValue(answer);
      await user.click(retryButton());

      await screen.findByText(empty);
      expect(listCategories).toHaveBeenCalledTimes(1);
    });

    it("na aba Categorias o aviso das categorias aparece, e de volta à parte só o dela", async () => {
      read.mockImplementation(readFailed);
      listCategories.mockImplementation(readFailed);
      const user = userEvent.setup();
      renderPage(address);
      await expectNotices(notice);

      await user.click(tab("Categorias"));
      await expectNotices(CATEGORIES);

      await user.click(tab(read === list ? "Lançamentos" : "Recorrentes"));
      await expectNotices(notice);
    });

    it("o foco no botão das categorias vai ao título quando o aviso da aba toma o lugar dele", async () => {
      const pending = deferred<never>();
      read.mockImplementation(() => pending.promise);
      listCategories.mockImplementation(readFailed);
      renderPage(address);
      await expectNotices(CATEGORIES);
      retryButton().focus();

      pending.reject(new Error("leitura falhou"));

      await expectNotices(notice);
      await waitFor(() => expect(document.activeElement).toBe(title()));
    });
  }
);

describe("Despesas, o aviso de uma parte fora da vista não esconde o das categorias", () => {
  it("a lista do mês em erro não esconde o aviso em Recorrentes", async () => {
    list.mockImplementation(readFailed);
    listCategories.mockImplementation(readFailed);

    renderPage("/expenses?ver=recorrentes");

    await screen.findByText("Nenhuma despesa recorrente.");
    await expectNotices(CATEGORIES);
  });

  it("as recorrentes em erro não escondem o aviso em Lançamentos", async () => {
    listRules.mockImplementation(readFailed);
    listCategories.mockImplementation(readFailed);
    const user = userEvent.setup();
    renderPage("/expenses?ver=recorrentes");
    await expectNotices("Não foi possível carregar as despesas recorrentes.");

    await user.click(tab("Lançamentos"));

    await expectNotices(CATEGORIES);
  });
});

describe("Despesas, a falha do Carregar mais", () => {
  it("é o aviso da aba: o das categorias sai e o Tentar novamente relê as duas", async () => {
    list.mockResolvedValue({
      ...emptyMonth,
      count: 2,
      expenses: [oneExpense],
      nextCursor: "c1",
      total: "20.00",
    });
    listCategories.mockImplementation(readFailed);
    renderPage();
    await screen.findByText("Frete da semana");
    await expectNotices(CATEGORIES);

    list.mockImplementationOnce(readFailed);
    fireEvent.click(screen.getByRole("button", { name: "Carregar mais" }));
    await expectNotices("Não foi possível carregar as despesas.");

    fireEvent.click(retryButton());

    await waitFor(() => expect(list).toHaveBeenCalledTimes(3));
    expect(listCategories).toHaveBeenCalledTimes(2);
  });
});
