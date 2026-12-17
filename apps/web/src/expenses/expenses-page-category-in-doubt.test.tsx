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
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  archiveCategory: vi.fn(),
  createCategory: vi.fn(),
  list: vi.fn(),
  listCategories: vi.fn(),
  listRules: vi.fn(),
  renameCategory: vi.fn(),
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    expense: {
      archiveCategory: api.archiveCategory,
      createCategory: api.createCategory,
      list: api.list,
      listCategories: api.listCategories,
      listRules: api.listRules,
      renameCategory: api.renameCategory,
    },
  },
}));

vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: (signal: AbortSignal) => Promise<unknown>) =>
    read(new AbortController().signal),
}));

import { StaticOrganizationProvider } from "../lib/current-organization";
import { CHANGE_FAULT_UNKNOWN } from "../lib/rpc-error";
import { expenseErrorMessage } from "./expense-errors";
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

const noAnswer = () => new TypeError("Failed to fetch");
const badGateway = () =>
  Object.assign(new Error("status 502"), {
    code: "BAD_GATEWAY",
    status: 502,
  });
const nameTaken = () =>
  Object.assign(new Error("conflict"), {
    code: "CONFLICT",
    data: { reason: "name-taken" },
    status: 409,
  });

let serverName: string;
let serverStatus: "active" | "archived";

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

async function openMenuItem(user: User, item: string) {
  await user.click(screen.getByRole("tab", { name: "Categorias" }));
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

const heldReads: Array<() => void> = [];

function holdListReads() {
  api.list.mockImplementation(
    (input: { cursor: string | null }) =>
      new Promise((resolve) => {
        heldReads.push(() => resolve(listAnswer(input)));
      })
  );
}

function releaseListReads() {
  api.list.mockImplementation((input: { cursor: string | null }) =>
    Promise.resolve(listAnswer(input))
  );
  for (const release of heldReads.splice(0)) {
    release();
  }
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
  heldReads.length = 0;
  api.list.mockImplementation((input: { cursor: string | null }) =>
    Promise.resolve(listAnswer(input))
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

describe("categorias: escrita sem saber se valeu", () => {
  it.each([
    ["recusada por 502", badGateway],
    ["com a conexão caída", noAnswer],
  ])(
    "renomear %s, salvo no servidor: as linhas mostram o nome novo, as páginas ficam e há um envio",
    async (_label, fault) => {
      api.renameCategory.mockImplementation(() => {
        serverName = "Transporte";
        return Promise.reject(fault());
      });
      const user = userEvent.setup();
      renderPage();
      await screen.findByText(FIRST_ROW);
      await loadSecondPage(user);
      expect(cursorsRead()).toEqual([null, PAGE_TWO]);

      holdListReads();

      await renameTo(user, "Transporte");

      await waitFor(() => expect(heldReads).toHaveLength(1));
      await screen.findByRole("button", {
        hidden: true,
        name: "Mais ações para Transporte",
      });
      releaseListReads();

      await waitFor(() => expect(text()).toContain(CHANGE_FAULT_UNKNOWN));
      await waitFor(() =>
        expect(cursorsRead()).toEqual([null, PAGE_TWO, null, PAGE_TWO])
      );
      await waitFor(() => expect(screen.getAllByText(NEW_ROW)).toHaveLength(3));
      expect(screen.queryAllByText(OLD_ROW)).toHaveLength(0);
      expect(screen.getByText(THIRD_ROW)).toBeTruthy();
      expect(api.renameCategory).toHaveBeenCalledTimes(1);
      expect(api.listCategories).toHaveBeenCalledTimes(2);
    }
  );

  it("arquivar com 502: categorias e lançamentos são lidos uma vez cada", async () => {
    api.archiveCategory.mockImplementation(() => {
      serverStatus = "archived";
      return Promise.reject(badGateway());
    });
    const user = userEvent.setup();
    renderPage();
    await screen.findByText(FIRST_ROW);
    expect(api.list).toHaveBeenCalledTimes(1);
    expect(api.listCategories).toHaveBeenCalledTimes(1);

    holdListReads();

    await openMenuItem(user, "Arquivar");

    await waitFor(() => expect(heldReads).toHaveLength(1));
    expect(api.listCategories).toHaveBeenCalledTimes(2);
    releaseListReads();

    await waitFor(() => expect(text()).toContain(CHANGE_FAULT_UNKNOWN));
    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(2));
    expect(api.listCategories).toHaveBeenCalledTimes(2);
    expect(api.archiveCategory).toHaveBeenCalledTimes(1);
  });

  it("criar com 502: os lançamentos não são lidos de novo", async () => {
    api.createCategory.mockRejectedValue(badGateway());
    const user = userEvent.setup();
    renderPage();
    await screen.findByText(FIRST_ROW);

    await user.click(screen.getByRole("tab", { name: "Categorias" }));
    await user.click(
      await screen.findByRole("button", { name: "Nova categoria" })
    );
    await user.type(await screen.findByLabelText("Nome da categoria"), "Taxas");
    await user.click(
      screen.getByRole("button", { name: "Adicionar categoria" })
    );

    await waitFor(() => expect(text()).toContain(CHANGE_FAULT_UNKNOWN));
    await waitFor(() => expect(api.listCategories).toHaveBeenCalledTimes(2));
    expect(api.createCategory).toHaveBeenCalledTimes(1);
    expect(api.list).toHaveBeenCalledTimes(1);
  });

  it("recusa certa (nome repetido): nenhuma releitura nova das linhas", async () => {
    const failure = nameTaken();
    api.renameCategory.mockRejectedValue(failure);
    const user = userEvent.setup();
    renderPage();
    await screen.findByText(FIRST_ROW);

    await renameTo(user, "Transporte");

    await screen.findByText(expenseErrorMessage(failure, "category-rename"));
    expect(api.list).toHaveBeenCalledTimes(1);
    expect(api.renameCategory).toHaveBeenCalledTimes(1);
  });
});
