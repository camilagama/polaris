// @vitest-environment happy-dom
import type {
  ExpenseCategoryReadModel,
  ExpenseReadModel,
} from "@polaris/contracts";
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { browserConnection } from "../lib/browser-connection";

const server = vi.hoisted(() => ({
  createCategory: vi.fn(),
  list: vi.fn(),
  listCategories: vi.fn(),
  listRules: vi.fn(),
}));

vi.mock("../lib/current-organization", () => ({
  useCurrentOrganization: () => ({
    organization: { role: "owner", timezone: "America/Sao_Paulo" },
    organizationId: "org-a",
  }),
}));
vi.mock("../lib/orpc", () => ({ orpcClient: { expense: server } }));
vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: () => Promise<unknown>) => read(),
}));
vi.mock("../lib/motion-level", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/motion-level")>()),
  useMotionLevel: () => "none" as const,
}));

const { ConnectionRequiredSlot } = await import(
  "../app-shell/connection-required-notice"
);
const { ExpensesPage } = await import("./expenses-page");

const CATEGORY: ExpenseCategoryReadModel = {
  archivedAt: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  groupKey: "operational",
  id: "f0000000-0000-4000-8000-000000000001",
  name: "Frete",
  organizationId: "org-a",
  status: "active",
  systemKey: null,
  updatedAt: "2026-01-01T00:00:00.000Z",
  version: 1,
};

function expense(suffix: string, description: string): ExpenseReadModel {
  return {
    amount: "10.00",
    categoryGroup: CATEGORY.groupKey,
    categoryId: CATEGORY.id,
    categoryName: CATEGORY.name,
    competenceOn: "2026-11-10",
    createdAt: "2026-11-10T12:00:00.000Z",
    description,
    id: `e0000000-0000-4000-8000-0000000000${suffix}`,
    organizationId: "org-a",
    payee: null,
    recurringRuleId: null,
    saleId: null,
    status: "active",
    updatedAt: "2026-11-10T12:00:00.000Z",
    version: 1,
    voidedAt: null,
  };
}

function listAnswer(
  rows: ExpenseReadModel[],
  nextCursor: string | null = null
) {
  return {
    count: rows.length,
    expenses: rows,
    nextCursor,
    total: rows.length === 0 ? "0.00" : "10.00",
    totalsByCategory: [],
  };
}

const LIGHT = expense("01", "Conta de luz");
const RENT = expense("02", "Aluguel da sala");
const RETRY = "Tentar novamente";
const TYPED_STAYS =
  "Esta tela precisa de conexão. O que você digitou fica aqui enquanto esta página estiver aberta.";
const LOADS_BY_ITSELF =
  "Esta tela precisa de conexão. Ela carrega sozinha quando a conexão voltar.";

const serverError = { code: "INTERNAL_SERVER_ERROR" };
const noAnswer = () => new TypeError("Failed to fetch");

/** The connection of the tab: the screen's own hook sees it drop and come back. */
let up = true;
const listeners = new Set<() => void>();

function connection(online: boolean) {
  return act(async () => {
    up = online;
    for (const listener of listeners) {
      listener();
    }
    await Promise.resolve();
  });
}

async function dropAndReturn() {
  await connection(false);
  await connection(true);
}

/** The screen under the strip of the shell, as the route draws it. */
function screenUnderStrip() {
  return (
    <>
      <ConnectionRequiredSlot form />
      <ExpensesPage />
    </>
  );
}

async function openPage() {
  let view: ReturnType<typeof render> | undefined;
  await act(async () => {
    view = await Promise.resolve(render(screenUnderStrip()));
  });
  return view as ReturnType<typeof render>;
}

/** The screen opened with no connection: the two reads got no answer. */
async function openOffline() {
  up = false;
  server.list.mockRejectedValueOnce(noAnswer());
  server.listCategories.mockRejectedValueOnce(noAnswer());
  await openPage();
}

function hold<T>(read: typeof server.list, result: T) {
  let answer: (value: T) => void = () => undefined;
  read.mockReturnValueOnce(
    new Promise((resolve) => {
      answer = resolve;
    })
  );
  return () =>
    act(async () => {
      await Promise.resolve(answer(result));
    });
}

const retries = () => screen.queryAllByRole("button", { name: RETRY });
const skeleton = () => document.querySelector('[data-state="loading"]');
const field = (label: string) =>
  screen.getByLabelText(label) as HTMLInputElement;

/** The sentence of the strip of the shell; an open form dialog says its own copy of it. */
const stripText = () =>
  document.getElementById("connection-required-text")?.textContent;

describe("Despesas, o que a volta da conexão lê", () => {
  beforeEach(() => {
    vi.useFakeTimers({
      now: new Date("2026-11-15T15:00:00.000Z"),
      toFake: ["Date"],
    });
    server.createCategory.mockReset();
    server.list.mockReset();
    server.list.mockResolvedValue(listAnswer([LIGHT]));
    server.listCategories.mockReset();
    server.listCategories.mockResolvedValue({ categories: [CATEGORY] });
    server.listRules.mockReset();
    server.listRules.mockResolvedValue({ rules: [] });
    up = true;
    listeners.clear();
    window.history.replaceState(null, "", "/expenses");
    vi.spyOn(browserConnection, "isOnline").mockImplementation(() => up);
    vi.spyOn(browserConnection, "subscribe").mockImplementation((listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    });
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("aberta sem conexão, a volta lê uma vez a lista e as categorias, com o esqueleto", async () => {
    await openOffline();
    expect(retries()).toHaveLength(2);
    const answerList = hold(server.list, listAnswer([LIGHT]));
    const answerCategories = hold(server.listCategories, {
      categories: [CATEGORY],
    });

    await connection(true);

    expect(server.list).toHaveBeenCalledTimes(2);
    expect(server.listCategories).toHaveBeenCalledTimes(2);
    expect(skeleton()).not.toBeNull();
    expect(retries()).toHaveLength(0);
    await answerCategories();
    await answerList();
    expect(screen.getByText("Conta de luz")).toBeTruthy();
    expect(server.listCategories).toHaveBeenCalledTimes(2);
  });

  it("com o erro do servidor, a queda e volta lê uma vez e mostra a lista", async () => {
    server.list.mockRejectedValueOnce(serverError);
    server.listCategories.mockRejectedValueOnce(serverError);
    await openPage();
    expect(retries()).toHaveLength(2);

    await dropAndReturn();

    expect(server.list).toHaveBeenCalledTimes(2);
    expect(server.listCategories).toHaveBeenCalledTimes(2);
    expect(screen.getByText("Conta de luz")).toBeTruthy();
    expect(retries()).toHaveLength(0);
  });

  it("com o erro do servidor e sem queda, não lê sozinha", async () => {
    server.list.mockRejectedValue(serverError);
    server.listCategories.mockRejectedValue(serverError);
    const view = await openPage();

    await act(async () => {
      view.rerender(screenUnderStrip());
      await new Promise<void>((done) => setImmediate(done));
    });

    expect(server.list).toHaveBeenCalledTimes(1);
    expect(server.listCategories).toHaveBeenCalledTimes(1);
    expect(retries()).toHaveLength(2);
  });

  it("só as categorias não lidas são lidas de novo", async () => {
    server.listCategories.mockRejectedValueOnce(serverError);
    await openPage();

    await dropAndReturn();

    expect(server.list).toHaveBeenCalledTimes(1);
    expect(server.listCategories).toHaveBeenCalledTimes(2);
  });

  it("as recorrentes não lidas são lidas de novo na volta, e as lidas não", async () => {
    window.history.replaceState(null, "", "/expenses?ver=recorrentes");
    server.listRules.mockRejectedValueOnce(noAnswer());
    await openOffline();

    await connection(true);

    expect(server.listRules).toHaveBeenCalledTimes(2);
    expect(screen.getByText("Nenhuma despesa recorrente.")).toBeTruthy();

    await dropAndReturn();

    expect(server.listRules).toHaveBeenCalledTimes(2);
  });

  it("com um formulário aberto e nada lido, a faixa diz que o digitado fica", async () => {
    const user = userEvent.setup();
    await openOffline();
    await user.click(screen.getByRole("tab", { name: "Categorias" }));
    expect(screen.getByText(LOADS_BY_ITSELF)).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Nova categoria" }));

    expect(stripText()).toBe(TYPED_STAYS);
  });

  it("uma categoria salva sem a lista de categorias lida não a faz passar por lida", async () => {
    const user = userEvent.setup();
    server.listCategories.mockRejectedValueOnce(serverError);
    server.createCategory.mockResolvedValue({ ...CATEGORY, name: "Embalagem" });
    await openPage();
    await user.click(screen.getByRole("tab", { name: "Categorias" }));
    await user.click(screen.getByRole("button", { name: "Nova categoria" }));
    await user.type(
      screen.getByRole("textbox", { name: "Nome da categoria" }),
      "Embalagem"
    );
    await user.click(
      screen.getByRole("button", { name: "Adicionar categoria" })
    );
    expect(server.createCategory).toHaveBeenCalledTimes(1);

    await dropAndReturn();

    expect(server.listCategories).toHaveBeenCalledTimes(2);
  });

  it("com a lista e as páginas já lidas, a queda e volta não lê de novo", async () => {
    const user = userEvent.setup();
    server.list
      .mockResolvedValueOnce(listAnswer([LIGHT], "page-2"))
      .mockResolvedValueOnce(listAnswer([RENT]));
    await openPage();
    await user.click(screen.getByRole("button", { name: "Carregar mais" }));

    await dropAndReturn();

    expect(server.list).toHaveBeenCalledTimes(2);
    expect(server.listCategories).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Conta de luz")).toBeTruthy();
    expect(screen.getByText("Aluguel da sala")).toBeTruthy();
  });

  it("com a página seguinte cortada e as linhas na tela, a volta não relê", async () => {
    const user = userEvent.setup();
    server.list
      .mockResolvedValueOnce(listAnswer([LIGHT], "page-2"))
      .mockRejectedValueOnce(serverError);
    await openPage();
    await user.click(screen.getByRole("button", { name: "Carregar mais" }));
    expect(retries()).toHaveLength(1);

    await dropAndReturn();

    expect(server.list).toHaveBeenCalledTimes(2);
    expect(screen.getByText("Conta de luz")).toBeTruthy();
  });

  it("sem conexão, a faixa diz que a tela carrega sozinha com nada lido, e que o digitado fica com a lista lida", async () => {
    await openOffline();
    expect(screen.getByText(LOADS_BY_ITSELF)).toBeTruthy();
    expect(screen.queryByText(TYPED_STAYS)).toBeNull();

    await connection(true);
    await connection(false);

    expect(screen.getByText(TYPED_STAYS)).toBeTruthy();
    expect(screen.queryByText(LOADS_BY_ITSELF)).toBeNull();
  });

  it("o mês lido e vazio conta como lido", async () => {
    server.list.mockResolvedValue(listAnswer([]));
    await openPage();

    await connection(false);
    expect(screen.getByText(TYPED_STAYS)).toBeTruthy();
    await connection(true);

    expect(server.list).toHaveBeenCalledTimes(1);
  });

  it("com o rascunho de despesa guardado e nada lido, a faixa diz que o digitado fica e a volta não o apaga", async () => {
    const user = userEvent.setup();
    await openOffline();
    await user.click(screen.getByRole("button", { name: "Nova despesa" }));
    await user.type(field("Descrição"), "Internet");
    await user.keyboard("{Escape}");

    expect(screen.getByText(TYPED_STAYS)).toBeTruthy();
    await connection(true);

    await user.click(screen.getByRole("button", { name: "Nova despesa" }));
    expect(field("Descrição").value).toBe("Internet");
  });

  it("a volta relê sem fechar o formulário de despesa aberto", async () => {
    const user = userEvent.setup();
    await openOffline();
    await user.click(screen.getByRole("button", { name: "Nova despesa" }));
    await user.type(field("Descrição"), "Internet");
    expect(stripText()).toBe(TYPED_STAYS);

    await connection(true);

    expect(server.list).toHaveBeenCalledTimes(2);
    expect(field("Descrição").value).toBe("Internet");
  });

  it.each([
    ["Categorias", "Nova categoria", "Nome da categoria"],
    ["Recorrentes", "Nova despesa recorrente", "Descrição"],
  ])(
    "o rascunho guardado em %s conta como digitado, e a volta não o apaga",
    async (tab, open, label) => {
      const user = userEvent.setup();
      server.listRules.mockRejectedValueOnce(noAnswer());
      await openOffline();
      await user.click(screen.getByRole("tab", { name: tab }));
      expect(screen.getByText(LOADS_BY_ITSELF)).toBeTruthy();
      await user.click(screen.getByRole("button", { name: open }));
      const dialogField = () =>
        screen.getByRole("dialog").querySelector<HTMLInputElement>(
          `#${CSS.escape(
            (
              screen.getByText(label, {
                selector: "label",
              }) as HTMLLabelElement
            ).htmlFor
          )}`
        ) as HTMLInputElement;
      await user.type(dialogField(), "Internet");
      await user.keyboard("{Escape}");

      expect(screen.getByText(TYPED_STAYS)).toBeTruthy();
      await connection(true);
      await connection(false);
      await connection(true);

      await user.click(screen.getByRole("button", { name: open }));
      expect(dialogField().value).toBe("Internet");
    }
  );
});
