// @vitest-environment happy-dom
import type { ExpenseCategoryReadModel } from "@polaris/contracts";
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

const api = vi.hoisted(() => ({
  archiveCategory: vi.fn(),
  listCategories: vi.fn(),
  renameCategory: vi.fn(),
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: { expense: api },
}));

vi.mock("../lib/motion-level", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/motion-level")>()),
  useMotionLevel: () => "none" as const,
}));

import { ExpenseCategoriesPanel } from "./expense-categories-panel";
import { useExpenseCategories } from "./use-expense-categories";

vi.setConfig({ testTimeout: 20_000 });
configure({ asyncUtilTimeout: 10_000 });

const CONFLICT_TEXT =
  "Já existe uma categoria com esse nome, talvez em Arquivadas, ou ela mudou em outro lugar. A lista foi atualizada.";

function category(
  id: string,
  name: string,
  version: number
): ExpenseCategoryReadModel {
  return {
    archivedAt: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    groupKey: "operational",
    id,
    name,
    organizationId: "org_1",
    status: "active",
    systemKey: null,
    updatedAt: "2026-01-01T00:00:00.000Z",
    version,
  };
}

/** The rows of the server, which refuses a command sent over a version that moved, as the real one does. */
let rows: ExpenseCategoryReadModel[] = [];

const conflict = () =>
  Object.assign(new Error("changed"), { code: "CONFLICT", status: 409 });
const noAnswer = () => new TypeError("Failed to fetch");
const refusedRead = () =>
  Object.assign(new Error("bad"), { code: "BAD_REQUEST", status: 400 });

function rowOf(id: string) {
  const row = rows.find((item) => item.id === id);
  if (!row) {
    throw new Error(`no category ${id}`);
  }
  return row;
}

function store(next: ExpenseCategoryReadModel) {
  rows = rows.map((item) => (item.id === next.id ? next : item));
  return next;
}

function renameRow(input: {
  expectedVersion: number;
  id: string;
  name: string;
}) {
  const row = rowOf(input.id);
  const taken = rows.some(
    (item) => item.id !== input.id && item.name === input.name
  );
  if (row.version !== input.expectedVersion) {
    throw conflict();
  }
  if (row.name === input.name) {
    return { category: row, changed: false };
  }
  if (taken) {
    throw conflict();
  }
  return {
    category: store({ ...row, name: input.name, version: row.version + 1 }),
    changed: true,
  };
}

function archiveRow(input: { expectedVersion: number; id: string }) {
  const row = rowOf(input.id);
  if (row.version !== input.expectedVersion) {
    throw conflict();
  }
  return {
    category: store({ ...row, status: "archived", version: row.version + 1 }),
    changed: true,
  };
}

function renamedElsewhere(name: string) {
  const row = rowOf("frete");
  store({ ...row, name, version: row.version + 1 });
}

/** The next save reaches the server and is written, and its answer never comes. */
function cutAfterSaving() {
  api.renameCategory.mockImplementationOnce((input) => {
    renameRow(input);
    return Promise.reject(noAnswer());
  });
}

let reread: () => Promise<boolean> = () => Promise.resolve(false);

function Panel() {
  const categories = useExpenseCategories("org_1");
  reread = categories.reload;
  return (
    <ExpenseCategoriesPanel
      onReload={categories.reload}
      onUpsert={categories.upsert}
      organizationId="org_1"
      state={categories.state}
    />
  );
}

type User = ReturnType<typeof userEvent.setup>;

const button = (name: string) =>
  screen.getByRole<HTMLButtonElement>("button", { name });
const nameField = () =>
  screen.getByLabelText<HTMLInputElement>("Nome da categoria");
const sentVersions = () =>
  api.renameCategory.mock.calls.map(([input]) => input.expectedVersion);
const dialogGone = () =>
  waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

async function renderPanel() {
  const user = userEvent.setup();
  render(<Panel />);
  await screen.findByText("Frete");
  return user;
}

async function readListAgain() {
  await act(async () => {
    await reread();
  });
}

async function openRename(user: User, current: string) {
  await user.click(button(`Mais ações para ${current}`));
  await user.click(
    await screen.findByRole("menuitem", {
      name: `Renomear categoria ${current}`,
    })
  );
  await screen.findByRole("dialog");
}

async function typeName(user: User, name: string) {
  await user.clear(nameField());
  await user.type(nameField(), name);
}

async function save(user: User) {
  await waitFor(() => expect(button("Salvar alterações").disabled).toBe(false));
  await user.click(button("Salvar alterações"));
}

async function saidInTheForm(text: string) {
  await within(screen.getByRole("dialog")).findByText(text);
}

beforeEach(() => {
  rows = [category("frete", "Frete", 3), category("aluguel", "Aluguel", 1)];
  api.listCategories.mockImplementation(async () => ({
    categories: rows.map((row) => ({ ...row })),
  }));
  api.renameCategory.mockImplementation(async (input) => renameRow(input));
  api.archiveCategory.mockImplementation(async (input) => archiveRow(input));
});

afterEach(() => {
  cleanup();
  api.archiveCategory.mockReset();
  api.listCategories.mockReset();
  api.renameCategory.mockReset();
});

describe("renomear depois de outro aparelho trocar o nome", () => {
  it("manda a versão da abertura, avisa e deixa o digitado", async () => {
    const user = await renderPanel();
    await openRename(user, "Frete");
    await typeName(user, "Fretes");
    renamedElsewhere("Entrega");
    await readListAgain();

    await save(user);

    await saidInTheForm(CONFLICT_TEXT);
    expect(sentVersions()).toEqual([3]);
    expect(nameField().value).toBe("Fretes");
    expect(rowOf("frete").name).toBe("Entrega");
  });

  it("o mesmo com o formulário fechado por Esc e reaberto com o digitado", async () => {
    const user = await renderPanel();
    await openRename(user, "Frete");
    await typeName(user, "Fretes");
    await user.keyboard("{Escape}");
    await dialogGone();
    renamedElsewhere("Entrega");
    await readListAgain();
    await openRename(user, "Entrega");
    expect(nameField().value).toBe("Fretes");

    await save(user);

    await saidInTheForm(CONFLICT_TEXT);
    expect(sentVersions()).toEqual([3]);
    expect(nameField().value).toBe("Fretes");
    expect(rowOf("frete").name).toBe("Entrega");
  });

  it("depois do aviso, salvar de novo leva a versão relida e conclui", async () => {
    const user = await renderPanel();
    await openRename(user, "Frete");
    await typeName(user, "Fretes");
    renamedElsewhere("Entrega");
    await readListAgain();
    await save(user);
    await saidInTheForm(CONFLICT_TEXT);

    await save(user);

    await dialogGone();
    expect(sentVersions()).toEqual([3, 4]);
    expect(rowOf("frete").name).toBe("Fretes");
  });

  it("uma troca feita depois do aviso é avisada de novo", async () => {
    const user = await renderPanel();
    await openRename(user, "Frete");
    await typeName(user, "Fretes");
    renamedElsewhere("Entrega");
    await save(user);
    await saidInTheForm(CONFLICT_TEXT);
    renamedElsewhere("Envio");
    await readListAgain();

    await save(user);

    await saidInTheForm(CONFLICT_TEXT);
    expect(sentVersions()).toEqual([3, 4]);
    expect(rowOf("frete").name).toBe("Envio");
  });

  it("Cancelar e abrir de novo antes de a releitura chegar não adota a versão que o formulário novo não avisou", async () => {
    const user = await renderPanel();
    await openRename(user, "Frete");
    await typeName(user, "Fretes");
    renamedElsewhere("Entrega");
    let answer: () => void = () => undefined;
    api.listCategories.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answer = () => resolve({ categories: rows });
        })
    );
    await save(user);
    await waitFor(() => expect(api.listCategories).toHaveBeenCalledTimes(2));
    await user.click(button("Cancelar"));
    await dialogGone();
    await openRename(user, "Frete");
    await act(async () => answer());
    await typeName(user, "Carreto");

    await save(user);

    await saidInTheForm(CONFLICT_TEXT);
    expect(sentVersions()).toEqual([3, 3]);
    expect(rowOf("frete").name).toBe("Entrega");
  });

  it("nome já usado avisa e o salvar seguinte conclui", async () => {
    const user = await renderPanel();
    await openRename(user, "Frete");
    await typeName(user, "Aluguel");
    await save(user);
    await saidInTheForm(CONFLICT_TEXT);
    await typeName(user, "Fretes");

    await save(user);

    await dialogGone();
    expect(sentVersions()).toEqual([3, 3]);
    expect(rowOf("frete").name).toBe("Fretes");
  });
});

describe("renomear sem resposta certa", () => {
  it("o que gravou e é reenviado não vira conflito", async () => {
    cutAfterSaving();
    const user = await renderPanel();
    await openRename(user, "Frete");
    await typeName(user, "Fretes");
    await save(user);
    await screen.findByText("Fretes");

    await save(user);

    await dialogGone();
    expect(sentVersions()).toEqual([3, 4]);
    screen.getByText("Categoria “Fretes” renomeada.");
  });

  it("com a releitura da dúvida recusada, o reenvio relê a lista antes de mandar", async () => {
    cutAfterSaving();
    const user = await renderPanel();
    api.listCategories.mockRejectedValueOnce(refusedRead());
    await openRename(user, "Frete");
    await typeName(user, "Fretes");
    await save(user);
    await waitFor(() => expect(api.listCategories).toHaveBeenCalledTimes(2));

    await save(user);

    await dialogGone();
    expect(sentVersions()).toEqual([3, 4]);
  });

  it("outro aparelho gravou por cima do envio cortado: é conflito", async () => {
    cutAfterSaving();
    const user = await renderPanel();
    api.listCategories.mockRejectedValueOnce(refusedRead());
    await openRename(user, "Frete");
    await typeName(user, "Fretes");
    await save(user);
    await waitFor(() => expect(api.listCategories).toHaveBeenCalledTimes(2));
    renamedElsewhere("Entrega");
    renamedElsewhere("Fretes");

    await save(user);

    await saidInTheForm(CONFLICT_TEXT);
    expect(sentVersions()).toEqual([3, 3]);
  });

  it("o envio não gravou e outro aparelho trocou o nome: é conflito", async () => {
    api.renameCategory.mockRejectedValueOnce(noAnswer());
    const user = await renderPanel();
    await openRename(user, "Frete");
    await typeName(user, "Fretes");
    await save(user);
    await waitFor(() => expect(api.listCategories).toHaveBeenCalledTimes(2));
    renamedElsewhere("Entrega");

    await save(user);

    await saidInTheForm(CONFLICT_TEXT);
    expect(sentVersions()).toEqual([3, 3]);
    expect(rowOf("frete").name).toBe("Entrega");
  });
});

describe("o que esta tela mesma fez não é outro lugar", () => {
  it("duas trocas de nome em sequência não acusam conflito", async () => {
    const user = await renderPanel();
    await openRename(user, "Frete");
    await typeName(user, "Fretes");
    await save(user);
    await dialogGone();
    await openRename(user, "Fretes");
    await typeName(user, "Carreto");

    await save(user);

    await dialogGone();
    expect(sentVersions()).toEqual([3, 4]);
    expect(rowOf("frete").name).toBe("Carreto");
  });

  it("arquivar depois de um envio cortado que gravou também não vira conflito", async () => {
    cutAfterSaving();
    const user = await renderPanel();
    await openRename(user, "Frete");
    await typeName(user, "Fretes");
    await save(user);
    await screen.findByText("Fretes");
    await user.keyboard("{Escape}");
    await dialogGone();
    await user.click(button("Mais ações para Fretes"));
    await user.click(
      await screen.findByRole("menuitem", { name: "Arquivar categoria Fretes" })
    );
    await screen.findByText("Categoria “Fretes” arquivada.");
    await user.click(screen.getByRole("tab", { name: "Arquivadas" }));
    await openRename(user, "Fretes");
    await typeName(user, "Carreto");

    await save(user);

    await dialogGone();
    expect(sentVersions()).toEqual([3, 5]);
    expect(rowOf("frete").name).toBe("Carreto");
  });

  it("arquivar com o digitado guardado não vira conflito ao salvar", async () => {
    const user = await renderPanel();
    await openRename(user, "Frete");
    await typeName(user, "Fretes");
    await user.keyboard("{Escape}");
    await dialogGone();
    await user.click(button("Mais ações para Frete"));
    await user.click(
      await screen.findByRole("menuitem", { name: "Arquivar categoria Frete" })
    );
    await screen.findByText("Categoria “Frete” arquivada.");
    await user.click(screen.getByRole("tab", { name: "Arquivadas" }));
    await openRename(user, "Frete");
    expect(nameField().value).toBe("Fretes");

    await save(user);

    await dialogGone();
    expect(sentVersions()).toEqual([4]);
    expect(rowOf("frete").name).toBe("Fretes");
  });
});
