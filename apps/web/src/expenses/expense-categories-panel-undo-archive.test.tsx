// @vitest-environment happy-dom
import { ORPCError } from "@orpc/client";
import type { ExpenseCategoryReadModel } from "@polaris/contracts";
import {
  act,
  cleanup,
  configure,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useCallback, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  archiveCategory: vi.fn(),
  createCategory: vi.fn(),
  renameCategory: vi.fn(),
  restoreCategory: vi.fn(),
}));
const connection = vi.hoisted(() => ({ online: true }));

vi.mock("../lib/orpc", () => ({ orpcClient: { expense: api } }));
vi.mock("../lib/motion-level", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/motion-level")>()),
  useMotionLevel: () => "none" as const,
}));
vi.mock("../lib/browser-connection", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("../lib/browser-connection")>();
  return {
    ...original,
    browserConnection: {
      ...original.browserConnection,
      isOnline: () => connection.online,
    },
    useConnectionOnline: () => connection.online,
  };
});

import { ExpenseCategoriesPanel } from "./expense-categories-panel";
import { expenseErrorMessage } from "./expense-errors";

vi.setConfig({ testTimeout: 30_000 });
configure({ asyncUtilTimeout: 10_000 });

const FRETE_ARCHIVED = "Categoria “Frete” arquivada.";
const FRETE_RESTORED = "Categoria “Frete” restaurada.";

function category(name: string, version: number): ExpenseCategoryReadModel {
  return {
    archivedAt: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    groupKey: "operational",
    id: `id-${name}`,
    name,
    organizationId: "org_1",
    status: "active",
    systemKey: null,
    updatedAt: "2026-01-01T00:00:00.000Z",
    version,
  };
}

let rows: ExpenseCategoryReadModel[] = [];

function rowOfServer(id: string) {
  const row = rows.find((item) => item.id === id);
  if (!row) {
    throw new ORPCError("NOT_FOUND");
  }
  return row;
}

function store(next: ExpenseCategoryReadModel) {
  rows = rows.map((item) => (item.id === next.id ? next : item));
  return next;
}

function move(id: string, status: ExpenseCategoryReadModel["status"]) {
  const before = rowOfServer(id);
  return {
    category: store({ ...before, status, version: before.version + 1 }),
    changed: true,
  };
}

interface Command {
  expectedVersion: number;
  id: string;
}

function commandTo(status: ExpenseCategoryReadModel["status"]) {
  return ({ expectedVersion, id }: Command) => {
    if (rowOfServer(id).version !== expectedVersion) {
      return Promise.reject(new ORPCError("CONFLICT"));
    }
    return Promise.resolve(move(id, status));
  };
}

function Panel() {
  const [categories, setCategories] = useState(rows);
  const onReload = useCallback(() => {
    setCategories(rows);
    return Promise.resolve(true);
  }, []);
  const onUpsert = useCallback((next: ExpenseCategoryReadModel) => {
    setCategories((current) =>
      current.some((item) => item.id === next.id)
        ? current.map((item) => (item.id === next.id ? next : item))
        : [...current, next]
    );
  }, []);
  return (
    <ExpenseCategoriesPanel
      onReload={onReload}
      onUpsert={onUpsert}
      organizationId="org_1"
      state={{ categories, error: null, isLoading: false }}
    />
  );
}

function renderPanel() {
  const view = render(<Panel />);
  return {
    rerender: () => view.rerender(<Panel />),
    user: userEvent.setup(),
  };
}

type User = ReturnType<typeof userEvent.setup>;

const button = (name: string) =>
  screen.getByRole<HTMLButtonElement>("button", { name });
const undo = () => screen.queryByRole("button", { name: "Desfazer" });
const theUndo = () => button("Desfazer");
const rowOf = (name: string) =>
  document.querySelector<HTMLElement>(`[data-category-id="id-${name}"]`);

async function choose(user: User, name: string, item: string) {
  await user.click(button(`Mais ações para ${name}`));
  await user.click(
    await screen.findByRole("menuitem", { name: `${item} categoria ${name}` })
  );
}

async function archive(user: User) {
  await choose(user, "Frete", "Arquivar");
  await screen.findByText(FRETE_ARCHIVED);
  await screen.findByRole("button", { name: "Desfazer" });
}

function held<T>() {
  let settle: (value: T) => void = () => undefined;
  const promise = new Promise<T>((resolve) => {
    settle = resolve;
  });
  return {
    promise,
    resolve: (value: T) =>
      act(() => {
        settle(value);
        return Promise.resolve();
      }),
  };
}

beforeEach(() => {
  connection.online = true;
  rows = [category("Frete", 3), category("Aluguel", 1)];
  for (const mock of Object.values(api)) {
    mock.mockReset();
  }
  api.archiveCategory.mockImplementation(commandTo("archived"));
  api.restoreCategory.mockImplementation(commandTo("active"));
});

afterEach(cleanup);

describe("Categorias de despesa: Desfazer no aviso de arquivada", () => {
  it("restaura com a versão que o arquivar devolveu, sem botão depois e com o foco no aviso", async () => {
    const { user } = renderPanel();
    await archive(user);
    expect(rowOf("Frete")).toBeNull();

    await user.click(theUndo());

    await screen.findByText(FRETE_RESTORED);
    expect(api.restoreCategory).toHaveBeenCalledExactlyOnceWith({
      expectedVersion: 4,
      id: "id-Frete",
      organizationId: "org_1",
    });
    expect(rowOf("Frete")).not.toBeNull();
    expect(screen.queryByText(FRETE_ARCHIVED)).toBeNull();
    expect(undo()).toBeNull();
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("group", { name: FRETE_RESTORED })
      )
    );
  });

  it("restaurar pelo menu em seguida não oferece Desfazer", async () => {
    const { user } = renderPanel();
    await archive(user);
    await user.click(screen.getByRole("tab", { name: "Arquivadas" }));

    await choose(user, "Frete", "Restaurar");

    await screen.findByText(FRETE_RESTORED);
    expect(undo()).toBeNull();
  });

  it("o arquivar que não mudou nada não oferece Desfazer", async () => {
    const { user } = renderPanel();
    await archive(user);
    api.archiveCategory.mockImplementation(({ id }: Command) =>
      Promise.resolve({ ...move(id, "archived"), changed: false })
    );

    await choose(user, "Aluguel", "Arquivar");

    await screen.findByText("Categoria “Aluguel” arquivada.");
    expect(undo()).toBeNull();
  });

  it("renomear em seguida tira o Desfazer", async () => {
    api.renameCategory.mockImplementation(({ id }: Command) =>
      Promise.resolve({
        category: store({ ...rowOfServer(id), name: "Locação", version: 2 }),
        changed: true,
      })
    );
    const { user } = renderPanel();
    await archive(user);

    await choose(user, "Aluguel", "Renomear");
    const field = await screen.findByLabelText("Nome da categoria");
    await user.clear(field);
    await user.type(field, "Locação");
    await user.click(button("Salvar alterações"));

    await screen.findByText("Categoria “Locação” renomeada.");
    expect(screen.queryByText(FRETE_ARCHIVED)).toBeNull();
    expect(undo()).toBeNull();
  });

  it("adicionar em seguida tira o Desfazer", async () => {
    api.createCategory.mockResolvedValue(category("Seguro", 1));
    const { user } = renderPanel();
    await archive(user);

    await user.click(button("Nova categoria"));
    await user.type(
      await screen.findByLabelText("Nome da categoria"),
      "Seguro"
    );
    await user.click(button("Adicionar categoria"));

    await screen.findByText("Categoria “Seguro” adicionada.");
    expect(undo()).toBeNull();
  });

  it("abrir a janela tira o aviso e o Desfazer", async () => {
    const { user } = renderPanel();
    await archive(user);

    await user.click(button("Nova categoria"));
    await screen.findByRole("dialog", { name: "Nova categoria" });
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    expect(screen.queryByText(FRETE_ARCHIVED)).toBeNull();
    expect(undo()).toBeNull();
  });

  it("trocar Ativas e Arquivadas mantém o aviso, como antes, e o Desfazer ainda restaura", async () => {
    const { user } = renderPanel();
    await archive(user);

    await user.click(screen.getByRole("tab", { name: "Arquivadas" }));

    expect(screen.getByText(FRETE_ARCHIVED)).toBeDefined();
    await user.click(theUndo());
    await screen.findByText(FRETE_RESTORED);
  });

  it("sem conexão fica desligado, lê a faixa e não envia", async () => {
    const { rerender, user } = renderPanel();
    await archive(user);

    connection.online = false;
    rerender();

    expect(theUndo().getAttribute("aria-disabled")).toBe("true");
    expect(theUndo().getAttribute("aria-describedby")).toBe(
      "connection-required-text"
    );
    theUndo().focus();
    await user.keyboard("{Enter}");
    await user.click(theUndo());
    expect(api.restoreCategory).not.toHaveBeenCalled();
  });

  it("com o desfazer em curso o aviso fica e o segundo toque não envia de novo", async () => {
    const answer = held<ReturnType<typeof move>>();
    api.restoreCategory.mockReturnValueOnce(answer.promise);
    const { user } = renderPanel();
    await archive(user);

    await user.click(theUndo());
    await user.click(theUndo());

    expect(screen.getByText(FRETE_ARCHIVED)).toBeDefined();
    expect(theUndo().getAttribute("aria-disabled")).toBe("true");
    expect(api.restoreCategory).toHaveBeenCalledOnce();
    await answer.resolve(move("id-Frete", "active"));
    await screen.findByText(FRETE_RESTORED);
  });

  it.each([
    ["indisponível", new ORPCError("SERVICE_UNAVAILABLE")],
    ["sem resposta", new TypeError("Failed to fetch")],
    ["excesso de pedidos", new ORPCError("TOO_MANY_REQUESTS")],
  ])(
    "falha passageira (%s): aviso, botão e recusa ficam, e dá para tentar de novo",
    async (_name, cause) => {
      const refusal = expenseErrorMessage(cause, "category-restore");
      api.restoreCategory.mockRejectedValueOnce(cause);
      const { user } = renderPanel();
      await archive(user);

      await user.click(theUndo());

      expect((await screen.findByRole("alert")).textContent).toBe(refusal);
      expect(screen.getByText(FRETE_ARCHIVED)).toBeDefined();
      expect(theUndo().getAttribute("aria-disabled")).toBeNull();
      await waitFor(() =>
        expect(document.activeElement).toBe(
          screen.getByRole("group", {
            name: (name) => name.includes(FRETE_ARCHIVED),
          })
        )
      );

      await user.click(theUndo());

      await screen.findByText(FRETE_RESTORED);
      expect(screen.queryByRole("alert")).toBeNull();
      expect(api.restoreCategory).toHaveBeenLastCalledWith(
        expect.objectContaining({ expectedVersion: 4 })
      );
      expect(api.restoreCategory).toHaveBeenCalledTimes(2);
    }
  );

  it("mudou em outro aparelho: o botão sai e a recusa é a de Restaurar", async () => {
    const { user } = renderPanel();
    await archive(user);
    store({ ...rowOfServer("id-Frete"), name: "Fretes", version: 5 });

    await user.click(theUndo());

    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toBe(
        "A categoria mudou em outro lugar. A lista foi atualizada."
      )
    );
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole("group"))
    );
    expect(undo()).toBeNull();
    expect(screen.queryByText(FRETE_ARCHIVED)).toBeNull();
  });

  it("não existe mais: o botão sai e a recusa é a de Restaurar", async () => {
    const { user } = renderPanel();
    await archive(user);
    rows = rows.filter((item) => item.id !== "id-Frete");

    await user.click(theUndo());

    expect((await screen.findByRole("alert")).textContent).toBe(
      "A categoria não existe mais nesta loja."
    );
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole("group"))
    );
    expect(undo()).toBeNull();
    expect(screen.queryByText(FRETE_ARCHIVED)).toBeNull();
  });

  it("quem foi a outro controle durante o desfazer continua nele", async () => {
    const answer = held<ReturnType<typeof move>>();
    api.restoreCategory.mockReturnValueOnce(answer.promise);
    const { user } = renderPanel();
    await archive(user);
    await user.click(theUndo());
    const elsewhere = document.body.appendChild(
      document.createElement("button")
    );
    elsewhere.focus();

    await answer.resolve(move("id-Frete", "active"));
    await screen.findByText(FRETE_RESTORED);
    await act(() => new Promise<void>((done) => window.setTimeout(done, 0)));

    expect(document.activeElement).toBe(elsewhere);
    elsewhere.remove();
  });

  it("resposta perdida de um desfazer que valeu: a releitura mostra a categoria e o aviso sai", async () => {
    const lost = new TypeError("Failed to fetch");
    api.restoreCategory.mockImplementationOnce(({ id }: Command) => {
      move(id, "active");
      return Promise.reject(lost);
    });
    const { user } = renderPanel();
    await archive(user);

    await user.click(theUndo());

    await waitFor(() => expect(screen.queryByText(FRETE_ARCHIVED)).toBeNull());
    expect(undo()).toBeNull();
    expect(screen.getByRole("alert").textContent).toBe(
      expenseErrorMessage(lost, "category-restore")
    );
  });
});
