// @vitest-environment happy-dom
import type {
  ExpenseCategoryReadModel,
  ExpenseReadModel,
  ExpenseRuleReadModel,
} from "@polaris/contracts";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  archiveRule: vi.fn(),
  list: vi.fn(),
  listCategories: vi.fn(),
  listRules: vi.fn(),
  renameCategory: vi.fn(),
  update: vi.fn(),
  void: vi.fn(),
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    expense: {
      archiveRule: api.archiveRule,
      list: api.list,
      listCategories: api.listCategories,
      listRules: api.listRules,
      renameCategory: api.renameCategory,
      update: api.update,
      void: api.void,
    },
  },
}));

vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: (signal: AbortSignal) => Promise<unknown>) =>
    read(new AbortController().signal),
}));

import { StaticOrganizationProvider } from "../lib/current-organization";
import { ExpensesPage } from "./expenses-page";

vi.setConfig({ testTimeout: 20_000 });

const organizationId = "org_1";
const NOW = new Date("2026-11-15T15:00:00.000Z");
const FRETE = "f0000000-0000-4000-8000-000000000001";
const RENT_RULE = "b0000000-0000-4000-8000-000000000001";

const UPDATED_LIST = "A lista foi atualizada.";
const RELOADED = "Os dados foram recarregados";

const EXPENSE_CUT = "A despesa mudou em outro lugar.";
const SAVE_CUT =
  "Esta despesa mudou em outro lugar, foi anulada ou a categoria escolhida não está mais disponível.";
const CATEGORY_CUT =
  "Já existe uma categoria com esse nome, talvez em Arquivadas, ou ela mudou em outro lugar.";
const RULE_CUT = "A despesa recorrente mudou em outro lugar.";

const conflict = () =>
  Object.assign(new Error("version_conflict"), {
    code: "CONFLICT",
    data: { reason: "version_conflict" },
    status: 409,
  });
const readFailed = () => new Error("leitura falhou");

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function category(): ExpenseCategoryReadModel {
  return {
    archivedAt: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    groupKey: "operational",
    id: FRETE,
    name: "Frete",
    organizationId,
    status: "active",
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
    categoryName: "Frete",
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

function rule(): ExpenseRuleReadModel {
  return {
    amount: "10.00",
    categoryGroup: "operational",
    categoryName: "Frete",
    description: "Aluguel",
    endsOn: null,
    frequency: "monthly",
    id: RENT_RULE,
    nextOccurrenceOn: "2026-12-05",
    payee: null,
    startsOn: "2026-01-05",
    status: "active",
    version: 3,
  } as unknown as ExpenseRuleReadModel;
}

function listAnswer() {
  return {
    count: 2,
    expenses: [expense(1), expense(2)],
    nextCursor: null,
    total: "20.00",
    totalsByCategory: [
      {
        categoryArchived: false,
        categoryId: FRETE,
        categoryName: "Frete",
        count: 2,
        total: "20.00",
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

async function voidFirst(user: User) {
  await user.click(
    await screen.findByRole("button", { name: "Mais ações para Despesa 1" })
  );
  await user.click(
    await screen.findByRole("menuitem", { name: "Anular despesa Despesa 1" })
  );
}

async function saveFirst(user: User) {
  await user.click(
    await screen.findByRole("button", { name: "Editar despesa Despesa 1" })
  );
  await user.click(
    await screen.findByRole("button", { name: "Salvar alterações" })
  );
}

async function renameFrete(user: User) {
  await user.click(screen.getByRole("tab", { name: "Categorias" }));
  await user.click(
    await screen.findByRole("button", { name: "Mais ações para Frete" })
  );
  await user.click(
    await screen.findByRole("menuitem", { name: "Renomear categoria Frete" })
  );
  const field = await screen.findByLabelText("Nome da categoria");
  await user.clear(field);
  await user.type(field, "Transporte");
  await user.click(
    await screen.findByRole("button", { name: "Salvar alterações" })
  );
}

async function pauseRent(user: User) {
  await user.click(screen.getByRole("tab", { name: "Recorrentes" }));
  await user.click(
    await screen.findByRole("button", { name: "Mais ações para Aluguel" })
  );
  await user.click(
    await screen.findByRole("menuitem", {
      name: "Pausar despesa recorrente Aluguel",
    })
  );
}

const text = () => document.body.textContent ?? "";

async function expectCut(sentence: string) {
  await waitFor(() => expect(text()).toContain(sentence));
  expect(text()).not.toContain(UPDATED_LIST);
  expect(text()).not.toContain(RELOADED);
}

async function expectWhole(sentence: string, tail: string) {
  await waitFor(() => expect(text()).toContain(`${sentence} ${tail}`));
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  window.history.replaceState(null, "", "/expenses");
  for (const mock of Object.values(api)) {
    mock.mockReset();
  }
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("o CONFLICT cuja releitura falhou", () => {
  beforeEach(() => {
    api.list.mockResolvedValue(listAnswer());
    api.listCategories.mockResolvedValue({ categories: [category()] });
    api.listRules.mockResolvedValue({ rules: [rule()] });
  });

  it("anular: a frase fica sem a atualização da lista", async () => {
    api.void.mockRejectedValue(conflict());
    api.list.mockImplementation(() =>
      api.void.mock.calls.length > 0
        ? Promise.reject(readFailed())
        : Promise.resolve(listAnswer())
    );
    const user = userEvent.setup();
    renderPage();
    await voidFirst(user);

    await expectCut(EXPENSE_CUT);
  });

  it("salvar: a frase fica sem os dados recarregados", async () => {
    api.update.mockRejectedValue(conflict());
    api.list.mockImplementation(() =>
      api.update.mock.calls.length > 0
        ? Promise.reject(readFailed())
        : Promise.resolve(listAnswer())
    );
    const user = userEvent.setup();
    renderPage();
    await saveFirst(user);

    await expectCut(SAVE_CUT);
  });

  it("salvar: só os lançamentos relidos não bastam, as categorias também têm de ler", async () => {
    api.update.mockRejectedValue(conflict());
    api.list.mockResolvedValue(listAnswer());
    api.listCategories.mockImplementation(() =>
      api.update.mock.calls.length > 0
        ? Promise.reject(readFailed())
        : Promise.resolve({ categories: [category()] })
    );
    const user = userEvent.setup();
    renderPage();
    await saveFirst(user);

    await expectCut(SAVE_CUT);
  });

  it("renomear categoria: a frase fica sem a atualização da lista", async () => {
    api.renameCategory.mockRejectedValue(conflict());
    api.listCategories.mockImplementation(() =>
      api.renameCategory.mock.calls.length > 0
        ? Promise.reject(readFailed())
        : Promise.resolve({ categories: [category()] })
    );
    const user = userEvent.setup();
    renderPage();
    await renameFrete(user);

    await expectCut(CATEGORY_CUT);
  });

  it("pausar recorrente: a frase fica sem a atualização da lista", async () => {
    api.archiveRule.mockRejectedValue(conflict());
    api.listRules.mockImplementation(() =>
      api.archiveRule.mock.calls.length > 0
        ? Promise.reject(readFailed())
        : Promise.resolve({ rules: [rule()] })
    );
    const user = userEvent.setup();
    renderPage();
    await pauseRent(user);

    await expectCut(RULE_CUT);
  });
});

describe("o CONFLICT cuja releitura concluiu", () => {
  beforeEach(() => {
    api.list.mockResolvedValue(listAnswer());
    api.listCategories.mockResolvedValue({ categories: [category()] });
    api.listRules.mockResolvedValue({ rules: [rule()] });
  });

  it("anular: a frase completa de hoje", async () => {
    api.void.mockRejectedValue(conflict());
    const user = userEvent.setup();
    renderPage();
    await voidFirst(user);

    await expectWhole(EXPENSE_CUT, UPDATED_LIST);
  });

  it("salvar: a frase completa de hoje", async () => {
    api.update.mockRejectedValue(conflict());
    const user = userEvent.setup();
    renderPage();
    await saveFirst(user);

    await expectWhole(
      SAVE_CUT,
      "Os dados foram recarregados; abra a despesa de novo para editar."
    );
  });

  it("renomear categoria: a frase completa de hoje", async () => {
    api.renameCategory.mockRejectedValue(conflict());
    const user = userEvent.setup();
    renderPage();
    await renameFrete(user);

    await expectWhole(CATEGORY_CUT, UPDATED_LIST);
  });

  it("pausar recorrente: a frase completa de hoje", async () => {
    api.archiveRule.mockRejectedValue(conflict());
    const user = userEvent.setup();
    renderPage();
    await pauseRent(user);

    await expectWhole(RULE_CUT, UPDATED_LIST);
  });

  it("enquanto a releitura não conclui, a frase fica sem a atualização", async () => {
    api.void.mockRejectedValue(conflict());
    const reread = deferred<ReturnType<typeof listAnswer>>();
    api.list.mockImplementation(() =>
      api.void.mock.calls.length > 0
        ? reread.promise
        : Promise.resolve(listAnswer())
    );
    const user = userEvent.setup();
    renderPage();
    await voidFirst(user);

    await expectCut(EXPENSE_CUT);
    reread.resolve(listAnswer());
    await expectWhole(EXPENSE_CUT, UPDATED_LIST);
  });

  it("outro comando começou durante a releitura: o fim dela não traz o aviso antigo de volta", async () => {
    api.void
      .mockRejectedValueOnce(conflict())
      .mockResolvedValue({ changed: true, expense: expense(2) });
    const reread = deferred<ReturnType<typeof listAnswer>>();
    let reads = 0;
    api.list.mockImplementation(() => {
      reads += 1;
      return reads === 2 ? reread.promise : Promise.resolve(listAnswer());
    });
    const user = userEvent.setup();
    renderPage();
    await voidFirst(user);
    await expectCut(EXPENSE_CUT);

    await user.click(
      screen.getByRole("button", { name: "Mais ações para Despesa 2" })
    );
    await user.click(
      await screen.findByRole("menuitem", { name: "Anular despesa Despesa 2" })
    );
    await waitFor(() =>
      expect(text()).toContain("Despesa “Despesa 2” anulada.")
    );

    reread.resolve(listAnswer());
    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(3));
    expect(text()).toContain("Despesa “Despesa 2” anulada.");
    expect(text()).not.toContain(EXPENSE_CUT);
  });

  it("dois conflitos seguidos: a releitura do primeiro não completa a frase do segundo", async () => {
    api.void.mockRejectedValue(conflict());
    const first = deferred<ReturnType<typeof listAnswer>>();
    const second = deferred<ReturnType<typeof listAnswer>>();
    let reads = 0;
    api.list.mockImplementation(() => {
      reads += 1;
      if (reads === 2) {
        return first.promise;
      }
      return reads === 3 ? second.promise : Promise.resolve(listAnswer());
    });
    const user = userEvent.setup();
    renderPage();
    await voidFirst(user);
    await expectCut(EXPENSE_CUT);

    await user.click(
      screen.getByRole("button", { name: "Mais ações para Despesa 2" })
    );
    await user.click(
      await screen.findByRole("menuitem", { name: "Anular despesa Despesa 2" })
    );
    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(3));

    await act(() => {
      first.resolve(listAnswer());
      return Promise.resolve();
    });
    await expectCut(EXPENSE_CUT);

    await act(() => {
      second.resolve(listAnswer());
      return Promise.resolve();
    });
    await expectWhole(EXPENSE_CUT, UPDATED_LIST);
  });
});
