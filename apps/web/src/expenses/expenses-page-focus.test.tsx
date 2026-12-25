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
  list: vi.fn(),
  listCategories: vi.fn(),
  listRules: vi.fn(),
  update: vi.fn(),
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: { expense: api },
}));

vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: (signal: AbortSignal) => Promise<unknown>) =>
    read(new AbortController().signal),
}));

vi.mock("../lib/motion-level", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/motion-level")>()),
  useMotionLevel: () => "none" as const,
}));

import { StaticOrganizationProvider } from "../lib/current-organization";
import { ExpensesPage } from "./expenses-page";

vi.setConfig({ testTimeout: 20_000 });
configure({ asyncUtilTimeout: 10_000 });

const organizationId = "org_1";
const NOW = new Date("2026-11-15T15:00:00.000Z");
const NARROW_QUERY = "not all and (min-width: 30rem)";
const SHARE_LINE = /Filtrar por Frete/;
const FILTER_BUTTON = /^Filtrar$/;
const FRETE = "f0000000-0000-4000-8000-000000000001";
const ALUGUEL = "a0000000-0000-4000-8000-000000000002";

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

const expense: ExpenseReadModel = {
  amount: "10.00",
  categoryGroup: "operational",
  categoryId: FRETE,
  categoryName: "Frete",
  competenceOn: "2026-11-10",
  createdAt: "2026-11-10T12:00:00.000Z",
  description: "Caixas",
  id: "e0000001-0000-4000-8000-000000000000",
  organizationId,
  payee: null,
  recurringRuleId: null,
  saleId: null,
  status: "active",
  updatedAt: "2026-11-10T12:00:00.000Z",
  version: 1,
  voidedAt: null,
};

function answer(expenses: ExpenseReadModel[]) {
  return {
    count: expenses.length,
    expenses,
    nextCursor: null,
    total: "30.00",
    totalsByCategory: [
      {
        categoryArchived: false,
        categoryId: FRETE,
        categoryName: "Frete",
        count: 1,
        total: "10.00",
      },
      {
        categoryArchived: false,
        categoryId: ALUGUEL,
        categoryName: "Aluguel",
        count: 1,
        total: "20.00",
      },
    ],
  };
}

type User = ReturnType<typeof userEvent.setup>;

function renderPage() {
  render(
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

const button = (name: string) => screen.getByRole("button", { name });
const focused = () =>
  document.activeElement?.getAttribute("aria-label") ??
  document.activeElement?.textContent;

async function openEdit(user: User) {
  await user.click(
    await screen.findByRole("button", { name: "Editar despesa Caixas" })
  );
  await screen.findByLabelText("Descrição");
}

async function formClosed() {
  await waitFor(() => expect(screen.queryByLabelText("Descrição")).toBeNull());
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  window.history.replaceState(null, "", "/expenses");
  for (const mock of Object.values(api)) {
    mock.mockReset();
  }
  api.list.mockResolvedValue(answer([expense]));
  api.listCategories.mockResolvedValue({
    categories: [category(FRETE, "Frete"), category(ALUGUEL, "Aluguel")],
  });
  api.listRules.mockResolvedValue({ rules: [] });
  api.update.mockResolvedValue({});
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("o foco depois do formulário de despesa", () => {
  it("cancelar a edição devolve o foco ao Editar da linha", async () => {
    const user = userEvent.setup();
    renderPage();
    await openEdit(user);

    await user.click(button("Cancelar"));

    await formClosed();
    await waitFor(() => expect(focused()).toBe("Editar despesa Caixas"));
  });

  it("na tela estreita, cancelar a edição devolve o foco ao menu da linha", async () => {
    const real = window.matchMedia.bind(window);
    vi.stubGlobal(
      "matchMedia",
      vi.fn((query: string) =>
        query === NARROW_QUERY
          ? {
              addEventListener: vi.fn(),
              matches: true,
              media: query,
              removeEventListener: vi.fn(),
            }
          : real(query)
      )
    );
    const user = userEvent.setup();
    renderPage();
    await user.click(
      await screen.findByRole("button", { name: "Mais ações para Caixas" })
    );
    await user.click(
      await screen.findByRole("menuitem", { name: "Editar despesa Caixas" })
    );
    await screen.findByLabelText("Descrição");

    await user.click(button("Cancelar"));

    await formClosed();
    await waitFor(() => expect(focused()).toBe("Mais ações para Caixas"));
  });

  it("quando a despesa salva sai do mês, o foco vai a Nova despesa", async () => {
    const user = userEvent.setup();
    renderPage();
    await openEdit(user);
    let release: () => void = () => undefined;
    api.list.mockImplementation(
      () =>
        new Promise((resolve) => {
          release = () => resolve(answer([]));
        })
    );

    await user.type(screen.getByLabelText("Descrição"), " grandes");
    await user.click(button("Salvar alterações"));
    await formClosed();
    await waitFor(() => expect(focused()).toBe("Editar despesa Caixas"));
    release();

    await waitFor(() => expect(focused()).toBe("Nova despesa"));
  });
});

describe("o que muda de lugar na tela de Despesas", () => {
  it("Nova despesa tocado em Categorias abre a parte Lançamentos", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Caixas");
    await user.click(screen.getByRole("tab", { name: "Categorias" }));

    await user.click(button("Nova despesa"));
    await screen.findByLabelText("Descrição");
    await user.click(button("Cancelar"));
    await formClosed();

    expect(
      screen
        .getByRole("tab", { name: "Lançamentos" })
        .getAttribute("aria-selected")
    ).toBe("true");
  });

  it("filtrar por uma linha de Por categoria deixa o foco em Filtrar", async () => {
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole("button", { name: SHARE_LINE }));

    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: FILTER_BUTTON })
      )
    );
  });
});
