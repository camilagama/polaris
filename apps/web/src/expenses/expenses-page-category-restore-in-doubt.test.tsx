// @vitest-environment happy-dom
import type {
  ExpenseCategoryReadModel,
  ExpenseReadModel,
} from "@polaris/contracts";
import {
  cleanup,
  configure,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  list: vi.fn(),
  listCategories: vi.fn(),
  listRules: vi.fn(),
  renameCategory: vi.fn(),
  restoreCategory: vi.fn(),
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    expense: {
      list: api.list,
      listCategories: api.listCategories,
      listRules: api.listRules,
      renameCategory: api.renameCategory,
      restoreCategory: api.restoreCategory,
    },
  },
}));

vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: (signal: AbortSignal) => Promise<unknown>) =>
    read(new AbortController().signal),
}));

import { StaticOrganizationProvider } from "../lib/current-organization";
import { CHANGE_FAULT_UNKNOWN } from "../lib/rpc-error";
import { ExpensesPage } from "./expenses-page";

vi.setConfig({ testTimeout: 20_000 });
configure({ asyncUtilTimeout: 10_000 });

const organizationId = "org_1";
const NOW = new Date("2026-11-15T15:00:00.000Z");
const FRETE = "f0000000-0000-4000-8000-000000000001";
const PAGE_TWO = "page-two";
const FIRST_ROW = /Despesa 1/;
const THIRD_ROW = /Despesa 3/;
const OLD_ROW = /^Frete · /;
const NEW_ROW = /^Transporte · /;
const LOAD_FAILED_TEXT =
  "Não foi possível carregar as despesas: a conexão falhou.";

const noAnswer = () => new TypeError("Failed to fetch");
const badGateway = () =>
  Object.assign(new Error("status 502"), {
    code: "BAD_GATEWAY",
    status: 502,
  });

let serverName: string;
let serverStatus: "active" | "archived";
let listFails: boolean;

function category(): ExpenseCategoryReadModel {
  return {
    archivedAt: serverStatus === "archived" ? "2026-01-02T00:00:00.000Z" : null,
    createdAt: "2026-01-01T00:00:00.000Z",
    groupKey: "operational",
    id: FRETE,
    name: serverName,
    organizationId,
    status: serverStatus,
    systemKey: null,
    updatedAt: "2026-01-01T00:00:00.000Z",
    version: 1,
  };
}

function expense(index: number): ExpenseReadModel {
  return {
    amount: "10.00",
    categoryGroup: "operational",
    categoryId: FRETE,
    categoryName: serverName,
    competenceOn: "2026-11-10",
    createdAt: "2026-11-10T12:00:00.000Z",
    description: `Despesa ${index}`,
    id: `e000000${index}-0000-4000-8000-000000000000`,
    organizationId,
    payee: null,
    recurringRuleId: null,
    saleId: null,
    status: "active",
    updatedAt: "2026-11-10T12:00:00.000Z",
    version: 1,
    voidedAt: null,
  };
}

function listAnswer({ cursor }: { cursor: string | null }) {
  const first = cursor === null;
  return {
    count: 3,
    expenses: first ? [expense(1), expense(2)] : [expense(3)],
    nextCursor: first ? PAGE_TWO : null,
    total: "30.00",
    totalsByCategory: [
      {
        categoryArchived: serverStatus === "archived",
        categoryId: FRETE,
        categoryName: serverName,
        count: 3,
        total: "30.00",
      },
    ],
  };
}

type User = ReturnType<typeof userEvent.setup>;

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

async function openMenuItem(user: User, item: string, view?: string) {
  await user.click(screen.getByRole("tab", { name: "Categorias" }));
  if (view !== undefined) {
    await user.click(await screen.findByRole("tab", { name: view }));
  }
  await user.click(
    await screen.findByRole("button", { name: "Mais ações para Frete" })
  );
  await user.click(
    await screen.findByRole("menuitem", { name: `${item} categoria Frete` })
  );
}

async function renameTo(user: User, name: string) {
  await openMenuItem(user, "Renomear");
  const field = await screen.findByLabelText("Nome da categoria");
  await user.clear(field);
  await user.type(field, name);
  await user.click(screen.getByRole("button", { name: "Salvar alterações" }));
}

async function loadSecondPage(user: User) {
  await user.click(
    await screen.findByRole("button", { name: "Carregar mais" })
  );
  await screen.findByText(THIRD_ROW);
}

const text = () => document.body.textContent ?? "";
const cursorsRead = () => api.list.mock.calls.map(([input]) => input.cursor);

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  window.history.replaceState(null, "", "/expenses");
  for (const mock of Object.values(api)) {
    mock.mockReset();
  }
  serverName = "Frete";
  serverStatus = "active";
  listFails = false;
  api.list.mockImplementation((input: { cursor: string | null }) =>
    listFails ? Promise.reject(noAnswer()) : Promise.resolve(listAnswer(input))
  );
  api.listCategories.mockImplementation(() =>
    Promise.resolve({ categories: [category()] })
  );
  api.listRules.mockResolvedValue({ rules: [] });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("restaurar categoria sem saber se valeu", () => {
  it.each([
    ["recusada por 502", badGateway],
    ["com a conexão caída", noAnswer],
  ])(
    "restaurar %s, salvo no servidor: relê categorias e lançamentos uma vez cada e mostra a categoria ativa",
    async (_label, fault) => {
      serverStatus = "archived";
      api.restoreCategory.mockImplementation(() => {
        serverStatus = "active";
        return Promise.reject(fault());
      });
      const user = userEvent.setup();
      renderPage();
      await screen.findByText(FIRST_ROW);
      expect(api.list).toHaveBeenCalledTimes(1);
      expect(api.listCategories).toHaveBeenCalledTimes(1);

      await openMenuItem(user, "Restaurar", "Arquivadas");

      await waitFor(() => expect(text()).toContain(CHANGE_FAULT_UNKNOWN));
      await waitFor(() => expect(api.list).toHaveBeenCalledTimes(2));
      await waitFor(() => expect(api.listCategories).toHaveBeenCalledTimes(2));
      expect(api.restoreCategory).toHaveBeenCalledTimes(1);
      expect(text()).toContain(CHANGE_FAULT_UNKNOWN);

      await user.click(await screen.findByRole("tab", { name: "Ativas" }));
      const region = await screen.findByRole("region", {
        name: "Operacional/Administrativa",
      });
      const frete = within(region).getByRole("listitem");
      expect(within(frete).getByText("Frete")).toBeTruthy();
      expect(within(frete).queryByText("Arquivada")).toBeNull();
      expect(api.list).toHaveBeenCalledTimes(2);
      expect(api.listCategories).toHaveBeenCalledTimes(2);
      expect(api.restoreCategory).toHaveBeenCalledTimes(1);
    }
  );
});

describe("renomear sem saber se valeu, com a releitura dos lançamentos falhando", () => {
  it("o aviso da dúvida fica, as linhas ficam, a leitura diz que falhou e uma nova leitura traz o nome novo sem novo envio", async () => {
    api.renameCategory.mockImplementation(() => {
      serverName = "Transporte";
      listFails = true;
      return Promise.reject(badGateway());
    });
    const user = userEvent.setup();
    renderPage();
    await screen.findByText(FIRST_ROW);
    await loadSecondPage(user);
    expect(cursorsRead()).toEqual([null, PAGE_TWO]);

    await renameTo(user, "Transporte");

    await waitFor(() => expect(text()).toContain(CHANGE_FAULT_UNKNOWN));
    await waitFor(() => expect(api.listCategories).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(3));

    await user.click(screen.getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(text()).toContain(CHANGE_FAULT_UNKNOWN));
    await user.click(await screen.findByRole("tab", { name: "Lançamentos" }));
    await screen.findByText(LOAD_FAILED_TEXT);
    expect(screen.getByText(FIRST_ROW)).toBeTruthy();
    expect(screen.getByText(THIRD_ROW)).toBeTruthy();
    expect(screen.queryAllByText(OLD_ROW)).toHaveLength(3);
    expect(screen.queryAllByText(NEW_ROW)).toHaveLength(0);
    expect(api.list).toHaveBeenCalledTimes(3);
    expect(api.listCategories).toHaveBeenCalledTimes(2);

    listFails = false;
    await user.click(screen.getByRole("button", { name: "Tentar novamente" }));

    await waitFor(() => expect(screen.getAllByText(NEW_ROW)).toHaveLength(2));
    expect(screen.queryAllByText(OLD_ROW)).toHaveLength(0);
    expect(screen.queryByText(THIRD_ROW)).toBeNull();
    expect(screen.queryByText(LOAD_FAILED_TEXT)).toBeNull();
    expect(api.list).toHaveBeenCalledTimes(4);
    expect(api.renameCategory).toHaveBeenCalledTimes(1);
  });
});
