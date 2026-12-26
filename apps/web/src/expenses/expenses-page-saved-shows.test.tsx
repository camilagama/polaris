// @vitest-environment happy-dom
import type {
  ExpenseCategoryReadModel,
  ExpenseReadModel,
  ExpenseRuleReadModel,
} from "@polaris/contracts";
import {
  act,
  cleanup,
  configure,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  create: vi.fn(),
  createCategory: vi.fn(),
  createRule: vi.fn(),
  list: vi.fn(),
  listCategories: vi.fn(),
  listRules: vi.fn(),
  update: vi.fn(),
  updateRule: vi.fn(),
  renameCategory: vi.fn(),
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
const FRETE = "f0000000-0000-4000-8000-000000000001";
const ALUGUEL = "a0000000-0000-4000-8000-000000000002";
const NARROW_QUERY = "not all and (min-width: 30rem)";
const SHARE_FRETE = /Filtrar por Frete/;

function category(
  id: string,
  name: string,
  status: ExpenseCategoryReadModel["status"] = "active"
): ExpenseCategoryReadModel {
  return {
    archivedAt: status === "active" ? null : "2026-10-01T00:00:00.000Z",
    createdAt: "2026-01-01T00:00:00.000Z",
    groupKey: "operational",
    id,
    name,
    organizationId,
    status,
    systemKey: null,
    updatedAt: "2026-01-01T00:00:00.000Z",
    version: 1,
  };
}

function expense(
  description: string,
  categoryId: string,
  extra: Partial<ExpenseReadModel> = {}
): ExpenseReadModel {
  return {
    amount: "10.00",
    categoryGroup: "operational",
    categoryId,
    categoryName: categoryId === FRETE ? "Frete" : "Aluguel",
    competenceOn: "2026-11-10",
    createdAt: "2026-11-10T12:00:00.000Z",
    description,
    id: `e-${description}`,
    organizationId,
    payee: null,
    recurringRuleId: null,
    saleId: null,
    status: "active",
    updatedAt: "2026-11-10T12:00:00.000Z",
    version: 1,
    voidedAt: null,
    ...extra,
  };
}

interface ListInput {
  categoryId: string | null;
  from?: string;
  status: ExpenseReadModel["status"];
  to?: string;
}

let stored: ExpenseReadModel[] = [];
let rules: ExpenseRuleReadModel[] = [];

/** The list as the server cuts it: month, status and category. */
function listOf({ categoryId, from, status, to }: ListInput) {
  const expenses = stored.filter(
    (item) =>
      item.status === status &&
      (categoryId === null || item.categoryId === categoryId) &&
      (from === undefined || item.competenceOn >= from) &&
      (to === undefined || item.competenceOn <= to)
  );
  return {
    count: expenses.length,
    expenses,
    nextCursor: null,
    total: "20.00",
    totalsByCategory: [FRETE, ALUGUEL].map((id) => ({
      categoryArchived: false,
      categoryId: id,
      categoryName: id === FRETE ? "Frete" : "Aluguel",
      count: 1,
      total: "10.00",
    })),
  };
}

type User = ReturnType<typeof userEvent.setup>;

function renderPage(search = "") {
  window.history.replaceState(null, "", `/expenses${search}`);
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
const tab = (name: string) => screen.getByRole("tab", { name });
const selected = (name: string) => tab(name).getAttribute("aria-selected");
const rowOf = (description: string) =>
  screen.queryByRole("heading", { level: 3, name: description });
const listedAs = (description: string) =>
  screen.findByRole("heading", { level: 3, name: description });
const focused = () =>
  document.activeElement?.getAttribute("aria-label") ??
  document.activeElement?.textContent;
const closed = () =>
  waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
const filterByFrete = () => screen.queryByRole("button", { name: SHARE_FRETE });

async function chooseCategory(user: User, name: string) {
  await user.click(screen.getByRole("combobox", { name: "Categoria" }));
  await user.click(await screen.findByRole("option", { name }));
}

/** "Nova despesa" filled and sent, in the given category; the date stays today. */
async function launch(user: User, description: string, categoryName: string) {
  await user.click(button("Nova despesa"));
  await user.type(await screen.findByLabelText("Valor"), "12,00");
  await chooseCategory(user, categoryName);
  await user.type(screen.getByLabelText("Descrição"), description);
  await user.click(button("Registrar despesa"));
}

async function showVoided(user: User) {
  await listedAs("Caixas");
  await user.click(tab("Anuladas"));
  await screen.findByText("Nenhuma despesa anulada neste período.");
}

/** The filter of one category, by the share line of the block; its block leaves with the filter. */
async function onlyFrete(user: User) {
  await listedAs("Aluguel da loja");
  await user.click(screen.getByRole("button", { name: SHARE_FRETE }));
  await waitFor(() => expect(rowOf("Aluguel da loja")).toBeNull());
  await listedAs("Caixas");
}

async function filteredByFrete() {
  await listedAs("Caixas");
  expect(rowOf("Aluguel da loja")).toBeNull();
  expect(filterByFrete()).toBeNull();
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  for (const mock of Object.values(api)) {
    mock.mockReset();
  }
  stored = [expense("Caixas", FRETE), expense("Aluguel da loja", ALUGUEL)];
  rules = [];
  api.list.mockImplementation((input: ListInput) =>
    Promise.resolve(listOf(input))
  );
  api.listCategories.mockResolvedValue({
    categories: [category(FRETE, "Frete"), category(ALUGUEL, "Aluguel")],
  });
  api.listRules.mockImplementation(() => Promise.resolve({ rules }));
  api.create.mockImplementation((input: ExpenseReadModel) => {
    const created = expense(input.description, input.categoryId, {
      competenceOn: input.competenceOn,
    });
    stored = [...stored, created];
    return Promise.resolve({ expense: created });
  });
  api.update.mockImplementation((input: ExpenseReadModel) => {
    stored = stored.map((item) =>
      item.id === input.id
        ? expense(input.description, input.categoryId, {
            competenceOn: input.competenceOn,
            id: input.id,
          })
        : item
    );
    return Promise.resolve({});
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("a despesa salva aparece na lista", () => {
  it('com "Anuladas" ligada, a nova passa a lista para "Ativas" e aparece', async () => {
    const user = userEvent.setup();
    renderPage();
    await showVoided(user);

    await launch(user, "Motoboy", "Frete");

    await listedAs("Motoboy");
    expect(selected("Ativas")).toBe("true");
    expect(selected("Anuladas")).toBe("false");
    screen.getByText("Despesa registrada.");
    await closed();
    await waitFor(() => expect(focused()).toBe("Nova despesa"));
  });

  it("nova em categoria diferente da filtrada tira o filtro e aparece", async () => {
    const user = userEvent.setup();
    renderPage();
    await onlyFrete(user);

    await launch(user, "Condomínio", "Aluguel");

    await listedAs("Condomínio");
    await listedAs("Aluguel da loja");
    await listedAs("Caixas");
    screen.getByText("Despesa registrada.");
  });

  it("nova na categoria filtrada mantém o filtro", async () => {
    const user = userEvent.setup();
    renderPage();
    await onlyFrete(user);

    await launch(user, "Motoboy", "Frete");

    await listedAs("Motoboy");
    await filteredByFrete();
    screen.getByText("Despesa registrada.");
  });

  it("de outro mês não mexe nos filtros e diz a que mês pertence", async () => {
    api.create.mockImplementation((input: ExpenseReadModel) => {
      const created = expense(input.description, input.categoryId, {
        competenceOn: "2026-10-10",
      });
      stored = [...stored, created];
      return Promise.resolve({ expense: created });
    });
    const user = userEvent.setup();
    renderPage("?mes=2026-10");
    await screen.findByText("Nenhuma despesa neste período.");
    await user.click(tab("Anuladas"));
    await screen.findByText("Nenhuma despesa anulada neste período.");

    // the date of the form is today (November); the month on screen is October
    await launch(user, "Motoboy", "Frete");

    await screen.findByText(
      "Despesa registrada. Ela pertence a novembro de 2026, que não é o mês exibido."
    );
    expect(selected("Anuladas")).toBe("true");
    expect(rowOf("Motoboy")).toBeNull();
  });

  it("recusa do servidor não muda filtro nenhum", async () => {
    api.create.mockRejectedValue(
      Object.assign(new Error("refused"), { code: "BAD_REQUEST" })
    );
    const user = userEvent.setup();
    renderPage();
    await showVoided(user);
    const reads = api.list.mock.calls.length;

    await launch(user, "Motoboy", "Frete");

    await screen.findByRole("alert");
    await user.click(button("Cancelar"));
    await closed();
    expect(selected("Anuladas")).toBe("true");
    screen.getByText("Nenhuma despesa anulada neste período.");
    expect(api.list).toHaveBeenCalledTimes(reads);
  });

  it("falha sem resposta do servidor também não muda o filtro", async () => {
    api.create.mockRejectedValue(new TypeError("Failed to fetch"));
    const user = userEvent.setup();
    renderPage();
    await onlyFrete(user);

    await launch(user, "Condomínio", "Aluguel");

    await screen.findByRole("alert");
    await user.click(button("Cancelar"));
    await closed();
    await filteredByFrete();
  });

  it("o conflito de versão na edição não muda o filtro", async () => {
    api.update.mockRejectedValue(
      Object.assign(new Error("stale"), { code: "CONFLICT" })
    );
    const user = userEvent.setup();
    renderPage();
    await onlyFrete(user);
    await user.click(button("Editar despesa Caixas"));
    await screen.findByLabelText("Descrição");
    await chooseCategory(user, "Aluguel");

    await user.click(button("Salvar alterações"));

    await closed();
    await screen.findByRole("alert");
    await filteredByFrete();
  });

  it("a releitura demorada não tira o foco de quem já foi a outro controle", async () => {
    const user = userEvent.setup();
    renderPage();
    await onlyFrete(user);
    await user.click(button("Editar despesa Caixas"));
    await screen.findByLabelText("Descrição");
    await chooseCategory(user, "Aluguel");
    let answer: () => void = () => undefined;
    api.list.mockImplementation(
      (input: ListInput) =>
        new Promise((resolve) => {
          answer = () => resolve(listOf(input));
        })
    );
    await user.click(button("Salvar alterações"));
    await closed();
    await waitFor(() => expect(focused()).toBe("Nova despesa"));
    tab("Recorrentes").focus();

    answer();

    await listedAs("Aluguel da loja");
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    expect(document.activeElement).toBe(tab("Recorrentes"));
  });

  it('um formulário aberto durante a releitura fica com o foco de "Nova despesa" ao fechar', async () => {
    const user = userEvent.setup();
    renderPage();
    await onlyFrete(user);
    await user.click(button("Editar despesa Caixas"));
    await screen.findByLabelText("Descrição");
    await chooseCategory(user, "Aluguel");
    let answer: () => void = () => undefined;
    api.list.mockImplementation(
      (input: ListInput) =>
        new Promise((resolve) => {
          answer = () => resolve(listOf(input));
        })
    );
    await user.click(button("Salvar alterações"));
    await closed();
    await user.click(button("Nova despesa"));
    await screen.findByLabelText("Descrição");
    await user.keyboard("{Escape}");
    await closed();
    await waitFor(() => expect(focused()).toBe("Nova despesa"));

    answer();

    await listedAs("Aluguel da loja");
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    expect(focused()).toBe("Nova despesa");
  });

  it('"Nova despesa" depois de um "Lançar de novo" devolve o foco a "Nova despesa"', async () => {
    const user = userEvent.setup();
    renderPage();
    await listedAs("Caixas");
    await user.click(button("Mais ações para Caixas"));
    await user.click(
      await screen.findByRole("menuitem", {
        name: "Lançar de novo a despesa Caixas",
      })
    );
    await screen.findByRole("dialog", { name: "Nova despesa" });
    await user.click(button("Cancelar"));
    await closed();
    await user.click(tab("Anuladas"));
    await screen.findByText("Nenhuma despesa anulada neste período.");

    await launch(user, "Motoboy", "Frete");

    await listedAs("Caixas");
    await closed();
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    expect(focused()).toBe("Nova despesa");
  });

  it("a edição para outra categoria tira o filtro e o foco volta ao Editar da linha", async () => {
    const user = userEvent.setup();
    renderPage();
    await onlyFrete(user);
    await user.click(button("Editar despesa Caixas"));
    await screen.findByLabelText("Descrição");

    await chooseCategory(user, "Aluguel");
    await user.click(button("Salvar alterações"));

    await listedAs("Aluguel da loja");
    await listedAs("Caixas");
    screen.getByText("Despesa atualizada.");
    await closed();
    await waitFor(() => expect(focused()).toBe("Editar despesa Caixas"));
  });

  it("o foco volta ao Editar da linha também quando a releitura demora", async () => {
    const user = userEvent.setup();
    renderPage();
    await onlyFrete(user);
    await user.click(button("Editar despesa Caixas"));
    await screen.findByLabelText("Descrição");
    await chooseCategory(user, "Aluguel");
    let answer: () => void = () => undefined;
    api.list.mockImplementation(
      (input: ListInput) =>
        new Promise((resolve) => {
          answer = () => resolve(listOf(input));
        })
    );

    await user.click(button("Salvar alterações"));

    await closed();
    // the rows leave while the new filters are read, and the focus cannot stay on one
    await waitFor(() => expect(rowOf("Caixas")).toBeNull());
    answer();
    await waitFor(() => expect(focused()).toBe("Editar despesa Caixas"));
    screen.getByText("Despesa atualizada.");
  });

  it('o "Lançar de novo" em outra categoria devolve o foco ao menu da linha de origem', async () => {
    const user = userEvent.setup();
    renderPage();
    await onlyFrete(user);
    await user.click(button("Mais ações para Caixas"));
    await user.click(
      await screen.findByRole("menuitem", {
        name: "Lançar de novo a despesa Caixas",
      })
    );
    await screen.findByRole("dialog", { name: "Nova despesa" });
    await chooseCategory(user, "Aluguel");

    await user.click(button("Registrar despesa"));

    await listedAs("Aluguel da loja");
    await closed();
    await waitFor(() => expect(focused()).toBe("Mais ações para Caixas"));
  });

  it("na tela estreita, a edição devolve o foco ao menu da linha", async () => {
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
    await onlyFrete(user);
    await user.click(button("Mais ações para Caixas"));
    await user.click(
      await screen.findByRole("menuitem", { name: "Editar despesa Caixas" })
    );
    await screen.findByLabelText("Descrição");
    await chooseCategory(user, "Aluguel");

    await user.click(button("Salvar alterações"));

    await listedAs("Aluguel da loja");
    await closed();
    await waitFor(() => expect(focused()).toBe("Mais ações para Caixas"));
  });
});

describe("a criada aparece na lista das outras partes", () => {
  it('a recorrente criada a partir de "Pausadas" volta para "Ativas"', async () => {
    api.createRule.mockImplementation((input: ExpenseRuleReadModel) => {
      const rule: ExpenseRuleReadModel = {
        amount: "12.00",
        archivedAt: null,
        categoryGroup: "operational",
        categoryId: input.categoryId,
        categoryName: "Frete",
        createdAt: "2026-11-15T12:00:00.000Z",
        description: input.description,
        endsOn: null,
        frequency: "monthly",
        generatedCount: 0,
        id: "r1",
        nextOccurrenceOn: "2026-12-15",
        organizationId,
        payee: null,
        startsOn: "2026-11-15",
        status: "active",
        updatedAt: "2026-11-15T12:00:00.000Z",
        version: 1,
      };
      rules = [rule];
      return Promise.resolve(rule);
    });
    const user = userEvent.setup();
    renderPage("?ver=recorrentes");
    await screen.findByText("Nenhuma despesa recorrente.");
    await user.click(tab("Pausadas"));

    await user.click(button("Nova despesa recorrente"));
    await user.type(
      await screen.findByLabelText("Valor de cada ocorrência"),
      "12,00"
    );
    await chooseCategory(user, "Frete");
    await user.type(screen.getByLabelText("Descrição"), "Internet");
    await user.click(button("Criar despesa recorrente"));

    await listedAs("Internet");
    expect(selected("Ativas")).toBe("true");
    screen.getByText("Recorrente criada.");
  });

  it('editar uma recorrente pausada continua em "Pausadas"', async () => {
    const paused: ExpenseRuleReadModel = {
      amount: "12.00",
      archivedAt: null,
      categoryGroup: "operational",
      categoryId: FRETE,
      categoryName: "Frete",
      createdAt: "2026-11-15T12:00:00.000Z",
      description: "Internet",
      endsOn: null,
      frequency: "monthly",
      generatedCount: 0,
      id: "r1",
      nextOccurrenceOn: "2026-12-15",
      organizationId,
      payee: null,
      startsOn: "2026-11-15",
      status: "archived",
      updatedAt: "2026-11-15T12:00:00.000Z",
      version: 1,
    };
    rules = [paused];
    api.updateRule.mockResolvedValue({ rule: paused });
    const user = userEvent.setup();
    renderPage("?ver=recorrentes");
    await user.click(await screen.findByRole("tab", { name: "Pausadas" }));
    await user.click(button("Editar despesa recorrente Internet"));
    await screen.findByLabelText("Descrição");

    await user.click(button("Salvar alterações"));

    await screen.findByText("Recorrente atualizada.");
    expect(selected("Pausadas")).toBe("true");
  });

  it('renomear uma categoria arquivada continua em "Arquivadas"', async () => {
    const archived = category(
      "c0000000-0000-4000-8000-000000000003",
      "Brindes",
      "archived"
    );
    api.listCategories.mockResolvedValue({ categories: [archived] });
    api.renameCategory.mockResolvedValue({
      category: { ...archived, name: "Mimos", version: 2 },
    });
    const user = userEvent.setup();
    renderPage("?ver=categorias");
    await user.click(await screen.findByRole("tab", { name: "Arquivadas" }));
    await user.click(button("Mais ações para Brindes"));
    await user.click(
      await screen.findByRole("menuitem", {
        name: "Renomear categoria Brindes",
      })
    );
    await user.clear(await screen.findByLabelText("Nome da categoria"));
    await user.type(screen.getByLabelText("Nome da categoria"), "Mimos");

    await user.click(button("Salvar alterações"));

    await screen.findByText("Categoria “Mimos” renomeada.");
    expect(selected("Arquivadas")).toBe("true");
  });

  it('a categoria criada a partir de "Arquivadas" volta para "Ativas"', async () => {
    api.createCategory.mockResolvedValue(
      category("c0000000-0000-4000-8000-000000000003", "Brindes")
    );
    const user = userEvent.setup();
    renderPage("?ver=categorias");
    await user.click(await screen.findByRole("tab", { name: "Arquivadas" }));

    await user.click(button("Nova categoria"));
    await user.type(
      await screen.findByLabelText("Nome da categoria"),
      "Brindes"
    );
    await user.click(button("Adicionar categoria"));

    await screen.findByText("Brindes");
    expect(selected("Ativas")).toBe("true");
    screen.getByText("Categoria “Brindes” adicionada.");
  });
});
