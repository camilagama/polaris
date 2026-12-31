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

vi.mock("./orpc", () => ({ orpcClient: { expense: api } }));

vi.mock("./motion-level", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./motion-level")>()),
  useMotionLevel: () => "none" as const,
}));

import { ExpenseCategoriesPanel } from "../expenses/expense-categories-panel";
import { useExpenseCategories } from "../expenses/use-expense-categories";

vi.setConfig({ testTimeout: 30_000 });
configure({ asyncUtilTimeout: 10_000 });

const CONFLICT_TEXT =
  "Já existe uma categoria com esse nome, talvez em Arquivadas, ou ela mudou em outro lugar. A lista foi atualizada.";

// the server's row, which refuses a command sent over a version that moved, as the real one does
let row: ExpenseCategoryReadModel;

function frete(): ExpenseCategoryReadModel {
  return {
    archivedAt: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    groupKey: "operational",
    id: "frete",
    name: "Frete",
    organizationId: "org_1",
    status: "active",
    systemKey: null,
    updatedAt: "2026-01-01T00:00:00.000Z",
    version: 3,
  };
}

function write(
  expectedVersion: number,
  change: Partial<ExpenseCategoryReadModel>
) {
  if (expectedVersion !== row.version) {
    throw Object.assign(new Error("changed"), {
      code: "CONFLICT",
      status: 409,
    });
  }
  row = { ...row, ...change, version: row.version + 1 };
  return { category: row, changed: true };
}

const renameRow = (input: { expectedVersion: number; name: string }) =>
  write(input.expectedVersion, { name: input.name });

/** The next rename is written by the server and its answer never comes. */
function cutAfterSaving() {
  api.renameCategory.mockImplementationOnce((input) => {
    renameRow(input);
    return Promise.reject(new TypeError("Failed to fetch"));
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

const nameField = () =>
  screen.getByLabelText<HTMLInputElement>("Nome da categoria");

async function renderPanel() {
  const user = userEvent.setup();
  render(<Panel />);
  await screen.findByText("Frete");
  return user;
}

async function openRename(user: User, current: string) {
  await user.click(
    screen.getByRole("button", { name: `Mais ações para ${current}` })
  );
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
  const button = () =>
    screen.getByRole<HTMLButtonElement>("button", {
      name: "Salvar alterações",
    });
  await waitFor(() => expect(button().disabled).toBe(false));
  await user.click(button());
}

/** Renames, loses the answer, and waits for the list read after it to bring the name that was written. */
async function renameCut(user: User, name: string) {
  cutAfterSaving();
  await typeName(user, name);
  await save(user);
  await screen.findByRole("button", {
    hidden: true,
    name: `Mais ações para ${name}`,
  });
}

const dialogGone = () =>
  waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

beforeEach(() => {
  row = frete();
  api.listCategories.mockImplementation(async () => ({
    categories: [{ ...row }],
  }));
  api.renameCategory.mockImplementation(async (input) => renameRow(input));
  api.archiveCategory.mockImplementation(async (input) =>
    write(input.expectedVersion, {
      archivedAt: "2026-01-02T00:00:00.000Z",
      status: "archived",
    })
  );
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("a versão que o renomear leva", () => {
  it("arquivar a categoria já trocada em outro aparelho não faz o nome guardado passar por cima da troca", async () => {
    const user = await renderPanel();
    await openRename(user, "Frete");
    await typeName(user, "Fretes");
    await user.keyboard("{Escape}");
    await dialogGone();
    row = { ...row, name: "Transporte", version: row.version + 1 };
    await act(async () => {
      await reread();
    });

    await user.click(
      screen.getByRole("button", { name: "Mais ações para Transporte" })
    );
    await user.click(
      await screen.findByRole("menuitem", {
        name: "Arquivar categoria Transporte",
      })
    );
    await screen.findByText("Categoria “Transporte” arquivada.");
    await user.click(screen.getByRole("tab", { name: "Arquivadas" }));
    await openRename(user, "Transporte");
    expect(nameField().value).toBe("Fretes");
    await save(user);

    expect(
      await within(screen.getByRole("dialog")).findByText(CONFLICT_TEXT)
    ).toBeTruthy();
    expect(row.name).toBe("Transporte");
  });

  it("dois renomear gravados sem resposta não viram conflito no terceiro", async () => {
    const user = await renderPanel();
    await openRename(user, "Frete");
    await renameCut(user, "Fretes");
    await renameCut(user, "Fretes BR");

    await typeName(user, "Entregas");
    await save(user);

    await dialogGone();
    expect(screen.queryByText(CONFLICT_TEXT)).toBeNull();
    expect(row.name).toBe("Entregas");
  });
});
