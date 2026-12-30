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

const NOTHING_CHANGED = "Nada mudou.";
const RENAMED = /renomeada/;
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

beforeEach(() => {
  rows = [category("frete", "Frete", 3), category("aluguel", "Aluguel", 1)];
  api.listCategories.mockImplementation(async () => ({
    categories: rows.map((row) => ({ ...row })),
  }));
  api.renameCategory.mockImplementation(async (input) => renameRow(input));
});

afterEach(() => {
  cleanup();
  api.listCategories.mockReset();
  api.renameCategory.mockReset();
});

/**
 * The form closes without a request when the name is the one it opened on, so `changed: false` reaches it after a
 * refusal: another device gave the category the name that is then typed here.
 */
async function sendTheNameAnotherDeviceGave(user: User) {
  await typeName(user, "Fretes");
  const row = rowOf("frete");
  store({ ...row, name: "Entrega", version: row.version + 1 });
  await act(async () => {
    await reread();
  });
  await save(user);
  await within(screen.getByRole("dialog")).findByText(CONFLICT_TEXT);
  await typeName(user, "Entrega");
  await save(user);
}

describe("aviso de uma categoria de despesa renomeada", () => {
  it("sem nada a mudar no servidor: diz Nada mudou.", async () => {
    const user = await renderPanel();
    await openRename(user, "Frete");

    await sendTheNameAnotherDeviceGave(user);

    await dialogGone();
    await screen.findByText(NOTHING_CHANGED);
    expect(screen.queryByText(RENAMED)).toBeNull();
    expect(sentVersions()).toEqual([3, 4]);
  });

  it("com o nome mudado: diz que renomeou", async () => {
    const user = await renderPanel();
    await openRename(user, "Frete");
    await typeName(user, "Fretes");

    await save(user);

    await dialogGone();
    await screen.findByText("Categoria “Fretes” renomeada.");
    expect(screen.queryByText(NOTHING_CHANGED)).toBeNull();
  });

  it("reenvio do digitado que ficou depois de fechar por Esc: mantém a frase", async () => {
    api.renameCategory.mockRejectedValueOnce(noAnswer());
    const user = await renderPanel();
    await openRename(user, "Frete");
    await typeName(user, "Fretes");
    await save(user);
    await waitFor(() => expect(api.listCategories).toHaveBeenCalledTimes(2));
    await user.keyboard("{Escape}");
    await dialogGone();
    api.renameCategory.mockResolvedValueOnce({
      category: { ...rowOf("frete"), name: "Fretes", version: 4 },
      changed: false,
    });

    await openRename(user, "Frete");
    await save(user);

    await dialogGone();
    await screen.findByText("Categoria “Fretes” renomeada.");
    expect(screen.queryByText(NOTHING_CHANGED)).toBeNull();
  });

  it("depois de Cancelar, abrir de novo é outra edição: diz Nada mudou.", async () => {
    api.renameCategory.mockRejectedValueOnce(noAnswer());
    const user = await renderPanel();
    await openRename(user, "Frete");
    await typeName(user, "Fretes");
    await save(user);
    await waitFor(() => expect(api.listCategories).toHaveBeenCalledTimes(2));
    await user.click(button("Cancelar"));
    await dialogGone();

    await openRename(user, "Frete");
    await sendTheNameAnotherDeviceGave(user);

    await dialogGone();
    await screen.findByText(NOTHING_CHANGED);
    expect(screen.queryByText(RENAMED)).toBeNull();
  });
});
