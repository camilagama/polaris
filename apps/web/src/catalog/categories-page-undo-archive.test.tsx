// @vitest-environment happy-dom
import { ORPCError } from "@orpc/client";
import type { CategoryReadModel } from "@polaris/contracts";
import {
  act,
  cleanup,
  configure,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { categoryErrorMessage } from "./categories-model";
import { CategoriesPage } from "./categories-page";

const api = vi.hoisted(() => ({
  archive: vi.fn(),
  create: vi.fn(),
  delete: vi.fn(),
  list: vi.fn(),
  rename: vi.fn(),
  restore: vi.fn(),
}));
const connection = vi.hoisted(() => ({ online: true }));

vi.mock("../lib/orpc", () => ({ orpcClient: { category: api } }));
vi.mock("../lib/motion-level", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/motion-level")>()),
  useMotionLevel: () => "none" as const,
}));
vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionOnline: () => connection.online,
}));
vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: (signal: AbortSignal) => Promise<unknown>) =>
    read(new AbortController().signal),
}));

vi.setConfig({ testTimeout: 30_000 });
configure({ asyncUtilTimeout: 10_000 });

const ORGANIZATION = {
  id: "org_1",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};

function category(name: string, suffix: string): CategoryReadModel {
  return {
    archivedAt: null,
    createdAt: "2026-10-14T12:00:00.000Z",
    deletedAt: null,
    id: `0199c2d0-0000-7000-8000-0000000000${suffix}`,
    name,
    organizationId: ORGANIZATION.id,
    status: "active",
    updatedAt: "2026-10-14T12:00:00.000Z",
  };
}

const shirts = category("Camisetas", "41");
const caps = category("Bonés", "42");

const SHIRTS_ARCHIVED = "Categoria “Camisetas” arquivada.";
const SHIRTS_RESTORED = "Categoria “Camisetas” restaurada.";

let rows: CategoryReadModel[] = [];
let writes = 0;

function move(id: string, status: CategoryReadModel["status"]) {
  const before = rows.find((row) => row.id === id);
  if (!before) {
    throw new Error("unknown category");
  }
  writes += 1;
  const after = {
    ...before,
    status,
    updatedAt: `2026-11-01T12:00:${String(writes).padStart(2, "0")}.000Z`,
  };
  rows = rows.map((row) => (row.id === id ? after : row));
  return { category: after, changed: true };
}

type User = ReturnType<typeof userEvent.setup>;

function page() {
  return (
    <StaticOrganizationProvider organization={ORGANIZATION}>
      <CategoriesPage />
    </StaticOrganizationProvider>
  );
}

async function renderPage() {
  const view = render(page());
  await screen.findByRole("button", { name: "Mais ações para Camisetas" });
  return {
    rerender: () => view.rerender(page()),
    user: userEvent.setup(),
  };
}

const button = (name: string) =>
  screen.getByRole<HTMLButtonElement>("button", { name });
const undo = () => screen.queryByRole("button", { name: "Desfazer" });
const theUndo = () => button("Desfazer");
const rowOf = (of: CategoryReadModel) =>
  document.querySelector<HTMLElement>(`[data-category-id="${of.id}"]`);

async function choose(user: User, of: CategoryReadModel, item: string) {
  await user.click(
    await screen.findByRole("button", { name: `Mais ações para ${of.name}` })
  );
  await user.click(await screen.findByRole("menuitem", { name: item }));
}

async function archive(user: User) {
  await choose(user, shirts, "Arquivar");
  await screen.findByText(SHIRTS_ARCHIVED);
  await screen.findByRole("button", { name: "Desfazer" });
  await screen.findByRole("button", { name: "Mais ações para Bonés" });
}

function held<T>() {
  let settle: (value: T) => void = () => undefined;
  let refuse: (cause: unknown) => void = () => undefined;
  const promise = new Promise<T>((resolve, reject) => {
    settle = resolve;
    refuse = reject;
  });
  return {
    promise,
    reject: (cause: unknown) =>
      act(() => {
        refuse(cause);
        return Promise.resolve();
      }),
    resolve: (value: T) =>
      act(() => {
        settle(value);
        return Promise.resolve();
      }),
  };
}

beforeEach(() => {
  connection.online = true;
  rows = [shirts, caps];
  writes = 0;
  for (const mock of Object.values(api)) {
    mock.mockReset();
  }
  api.list.mockImplementation(({ status }: { status: string }) =>
    Promise.resolve({ categories: rows.filter((row) => row.status === status) })
  );
  api.archive.mockImplementation(({ id }: { id: string }) =>
    Promise.resolve(move(id, "archived"))
  );
  api.restore.mockImplementation(({ id }: { id: string }) =>
    Promise.resolve(move(id, "active"))
  );
  api.delete.mockImplementation(({ id }: { id: string }) =>
    Promise.resolve(move(id, "deleted"))
  );
});

afterEach(cleanup);

describe("Categorias: Desfazer no aviso de arquivada", () => {
  it("restaura a mesma categoria, que volta a Ativas, sem botão depois e com o foco no aviso", async () => {
    const { user } = await renderPage();
    await archive(user);
    expect(rowOf(shirts)).toBeNull();

    await user.click(theUndo());

    await screen.findByText(SHIRTS_RESTORED);
    await screen.findByRole("button", { name: "Mais ações para Camisetas" });
    expect(api.restore).toHaveBeenCalledExactlyOnceWith({
      id: shirts.id,
      organizationId: ORGANIZATION.id,
    });
    expect(screen.queryByText(SHIRTS_ARCHIVED)).toBeNull();
    expect(undo()).toBeNull();
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("group", { name: SHIRTS_RESTORED })
      )
    );
  });

  it("restaurar pelo menu em seguida não oferece Desfazer", async () => {
    const { user } = await renderPage();
    await archive(user);
    await user.click(screen.getByRole("tab", { name: "Arquivadas" }));

    await choose(user, shirts, "Restaurar");

    await screen.findByText(SHIRTS_RESTORED);
    expect(undo()).toBeNull();
  });

  it("excluir em seguida tira o Desfazer", async () => {
    const { user } = await renderPage();
    await archive(user);
    await choose(user, caps, "Excluir…");

    await user.click(button("Excluir categoria"));

    await screen.findByText("Categoria “Bonés” excluída.");
    expect(undo()).toBeNull();
  });

  it("o arquivar que não mudou nada não oferece Desfazer", async () => {
    const { user } = await renderPage();
    await archive(user);
    api.archive.mockImplementation(({ id }: { id: string }) =>
      Promise.resolve({ ...move(id, "archived"), changed: false })
    );

    await choose(user, caps, "Arquivar");

    await screen.findByText("A categoria “Bonés” já estava nesse estado.");
    expect(undo()).toBeNull();
  });

  it("renomear em seguida tira o Desfazer", async () => {
    api.rename.mockResolvedValue({
      category: { ...caps, name: "Chapéus" },
      changed: true,
    });
    const { user } = await renderPage();
    await archive(user);

    await choose(user, caps, "Renomear");
    const field = await screen.findByRole("textbox", {
      name: "Nome da categoria",
    });
    await user.clear(field);
    await user.type(field, "Chapéus");
    await user.click(button("Salvar alterações"));

    await screen.findByText("Categoria “Chapéus” renomeada.");
    expect(screen.queryByText(SHIRTS_ARCHIVED)).toBeNull();
    expect(undo()).toBeNull();
  });

  it("adicionar em seguida tira o Desfazer", async () => {
    api.create.mockResolvedValue(category("Meias", "43"));
    const { user } = await renderPage();
    await archive(user);

    await user.click(button("Nova categoria"));
    await user.type(
      await screen.findByRole("textbox", { name: "Nome da categoria" }),
      "Meias"
    );
    await user.click(button("Adicionar categoria"));

    await screen.findByText("Categoria “Meias” adicionada.");
    expect(undo()).toBeNull();
  });

  it("trocar a aba do filtro tira o aviso e o Desfazer", async () => {
    const { user } = await renderPage();
    await archive(user);

    await user.click(screen.getByRole("tab", { name: "Arquivadas" }));

    expect(screen.queryByText(SHIRTS_ARCHIVED)).toBeNull();
    expect(undo()).toBeNull();
  });

  it("sem conexão fica desligado, lê a faixa e não envia", async () => {
    const { rerender, user } = await renderPage();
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
    expect(api.restore).not.toHaveBeenCalled();
  });

  it("com o desfazer em curso o aviso fica e o segundo toque não envia de novo", async () => {
    const answer = held<ReturnType<typeof move>>();
    api.restore.mockReturnValueOnce(answer.promise);
    const { user } = await renderPage();
    await archive(user);

    await user.click(theUndo());
    await user.click(theUndo());

    expect(screen.getByText(SHIRTS_ARCHIVED)).toBeDefined();
    expect(theUndo().getAttribute("aria-disabled")).toBe("true");
    expect(api.restore).toHaveBeenCalledOnce();
    await answer.resolve(move(shirts.id, "active"));
    await screen.findByText(SHIRTS_RESTORED);
  });

  it("com outra ação em curso, o Desfazer fica desligado e não envia", async () => {
    const first = held<ReturnType<typeof move>>();
    const second = held<ReturnType<typeof move>>();
    api.archive
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    const { user } = await renderPage();
    await choose(user, shirts, "Arquivar");
    await choose(user, caps, "Arquivar");

    await first.resolve(move(shirts.id, "archived"));
    await screen.findByText(SHIRTS_ARCHIVED);

    expect(theUndo().getAttribute("aria-disabled")).toBe("true");
    await user.click(theUndo());
    expect(api.restore).not.toHaveBeenCalled();
    await second.resolve(move(caps.id, "archived"));
    await screen.findByText("Categoria “Bonés” arquivada.");
  });

  it.each([
    ["indisponível", new ORPCError("SERVICE_UNAVAILABLE")],
    ["sem resposta", new TypeError("Failed to fetch")],
    ["excesso de pedidos", new ORPCError("TOO_MANY_REQUESTS")],
  ])(
    "falha passageira (%s): aviso, botão e recusa ficam, e dá para tentar de novo",
    async (_name, cause) => {
      const refusal = categoryErrorMessage(cause, "restore");
      api.restore.mockRejectedValueOnce(cause);
      const { user } = await renderPage();
      await archive(user);

      await user.click(theUndo());

      await screen.findByText(refusal);
      expect(screen.getByText(SHIRTS_ARCHIVED)).toBeDefined();
      expect(theUndo().getAttribute("aria-disabled")).toBeNull();
      const region = screen.getByRole("group", {
        name: (name) => name.includes(SHIRTS_ARCHIVED),
      });
      await waitFor(() => expect(document.activeElement).toBe(region));
      expect(within(region).getByRole("alert").textContent).toContain(refusal);

      await user.click(theUndo());

      await screen.findByText(SHIRTS_RESTORED);
      expect(screen.queryByText(refusal)).toBeNull();
      expect(api.restore).toHaveBeenCalledTimes(2);
    }
  );

  it("a recusa do desfazer de uma não tira o Desfazer da outra, arquivada nesse meio", async () => {
    const answer = held<ReturnType<typeof move>>();
    api.restore.mockReturnValueOnce(answer.promise);
    const { user } = await renderPage();
    await archive(user);
    await user.click(theUndo());
    await choose(user, caps, "Arquivar");
    await screen.findByText("Categoria “Bonés” arquivada.");

    await answer.reject(new ORPCError("NOT_FOUND"));

    await screen.findByRole("alert");
    expect(screen.getByText("Categoria “Bonés” arquivada.")).toBeDefined();
    await user.click(theUndo());
    await screen.findByText("Categoria “Bonés” restaurada.");
    expect(api.restore).toHaveBeenLastCalledWith({
      id: caps.id,
      organizationId: ORGANIZATION.id,
    });
  });

  it.each([
    [
      "excluída em outro aparelho",
      () => new ORPCError("CONFLICT", { data: { reason: "category_deleted" } }),
      "Esta categoria foi excluída em outro lugar. A lista foi atualizada.",
    ],
    [
      "não existe mais",
      () => new ORPCError("NOT_FOUND"),
      "A categoria não existe mais nesta loja. A lista foi atualizada.",
    ],
  ])(
    "recusa por mudança (%s): o botão sai e a recusa é a de Restaurar",
    async (_name, cause, refusal) => {
      api.restore.mockImplementation(() => {
        rows = rows.filter((row) => row.id !== shirts.id);
        return Promise.reject(cause());
      });
      const { user } = await renderPage();
      await archive(user);

      await user.click(theUndo());

      await waitFor(() => expect(undo()).toBeNull());
      expect((await screen.findByRole("alert")).textContent).toBe(refusal);
      expect(screen.queryByText(SHIRTS_ARCHIVED)).toBeNull();
      await waitFor(() =>
        expect(document.activeElement).toBe(screen.getByRole("group"))
      );
    }
  );

  it("resposta perdida de um desfazer que valeu: a releitura mostra a categoria e o aviso sai", async () => {
    api.restore.mockImplementationOnce(({ id }: { id: string }) => {
      move(id, "active");
      return Promise.reject(new TypeError("Failed to fetch"));
    });
    const { user } = await renderPage();
    await archive(user);

    await user.click(theUndo());

    await screen.findByRole("button", { name: "Mais ações para Camisetas" });
    await waitFor(() => expect(screen.queryByText(SHIRTS_ARCHIVED)).toBeNull());
    expect(undo()).toBeNull();
    expect(
      screen.getByText(
        categoryErrorMessage(new TypeError("Failed to fetch"), "restore")
      )
    ).toBeDefined();
  });
});
