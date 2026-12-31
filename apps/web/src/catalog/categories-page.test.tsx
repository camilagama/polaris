// @vitest-environment happy-dom
import type { CategoryReadModel } from "@polaris/contracts";
import { ORPCError } from "@orpc/client";
import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const list = vi.fn();
const create = vi.fn();
const rename = vi.fn();
const archive = vi.fn();
const restore = vi.fn();
const remove = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    category: {
      archive: (input: unknown) => archive(input),
      create: (input: unknown) => create(input),
      delete: (input: unknown) => remove(input),
      list: (input: unknown, options?: unknown) => list(input, options),
      rename: (input: unknown) => rename(input),
      restore: (input: unknown) => restore(input),
    },
  },
}));

vi.mock("../lib/motion-level", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/motion-level")>()),
  useMotionLevel: () => "none" as const,
}));

vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionOnline: () => true,
}));

import { TabPanelScope } from "../app-shell/screen-title";
import { NoWorkerAnswerError } from "../lib/connection";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { CategoriesPage } from "./categories-page";

const organizationId = "org_1";
const NEW_BUTTON = "Nova categoria";
const NAME_FIELD = "Nome da categoria";
const ADD_BUTTON = "Adicionar categoria";
const SAVE_BUTTON = "Salvar alterações";
const REQUIRED = "Informe o nome da categoria.";
const CATEGORY_ID = "0199c2d0-0000-7000-8000-000000000041";

function category(name: string): CategoryReadModel {
  return {
    archivedAt: null,
    createdAt: "2026-10-14T12:00:00.000Z",
    deletedAt: null,
    id: "0199c2d0-0000-7000-8000-000000000041",
    name,
    organizationId,
    status: "active",
    updatedAt: "2026-10-14T12:00:00.000Z",
  };
}

function renderPage(inTab = false) {
  const page = <CategoriesPage />;
  return render(
    <StaticOrganizationProvider
      organization={{
        id: organizationId,
        name: "Loja do teste",
        role: "owner",
        timezone: "America/Sao_Paulo",
      }}
    >
      {inTab ? <TabPanelScope>{page}</TabPanelScope> : page}
    </StaticOrganizationProvider>
  );
}

beforeEach(() => {
  list.mockImplementation(() => Promise.resolve({ categories: [] }));
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

type User = ReturnType<typeof userEvent.setup>;

async function openNewDialog(user: User) {
  await user.click(screen.getByRole("button", { name: NEW_BUTTON }));
  return screen.findByRole("dialog", { name: NEW_BUTTON });
}

async function openRenameDialog(user: User, name: string) {
  await user.click(
    await screen.findByRole("button", { name: `Mais ações para ${name}` })
  );
  await user.click(await screen.findByRole("menuitem", { name: "Renomear" }));
  return screen.findByRole("dialog", { name: "Renomear categoria" });
}

describe("the categories screen with an empty list", () => {
  it("has no field on the screen: 'Nova categoria' is a button that opens the dialog", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Nenhuma categoria ativa.");

    expect(screen.queryByRole("textbox", { name: NAME_FIELD })).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
    const button = screen.getByRole("button", { name: NEW_BUTTON });
    expect((button as HTMLButtonElement).disabled).toBe(false);

    const dialog = await openNewDialog(user);
    const field = within(dialog).getByRole("textbox", { name: NAME_FIELD });
    expect(field.getAttribute("placeholder")).toBe("Ex.: Acessórios");
    expect(within(dialog).getByText("0/100 caracteres")).toBeTruthy();
    expect(within(dialog).queryByText("Grupo")).toBeNull();
    await user.type(field, "Acessórios");
    expect((field as HTMLInputElement).value).toBe("Acessórios");
    expect(within(dialog).getByText("10/100 caracteres")).toBeTruthy();
  });

  it("sends the name typed in the dialog, closes it and says the category was created", async () => {
    const user = userEvent.setup();
    create.mockImplementation(({ name }: { name: string }) =>
      Promise.resolve(category(name))
    );
    renderPage();
    await screen.findByText("Nenhuma categoria ativa.");

    const dialog = await openNewDialog(user);
    await user.type(
      within(dialog).getByRole("textbox", { name: NAME_FIELD }),
      "Acessórios"
    );
    await user.click(within(dialog).getByRole("button", { name: ADD_BUTTON }));

    await waitFor(() =>
      expect(create).toHaveBeenCalledWith({
        name: "Acessórios",
        organizationId,
      })
    );
    expect(
      await screen.findByText("Categoria “Acessórios” adicionada.")
    ).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("is not offered in the tabs of archived and removed categories", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Nenhuma categoria ativa.");
    await user.click(screen.getByRole("tab", { name: "Arquivadas" }));

    await screen.findByText("Nenhuma categoria arquivada.");
    expect(screen.queryByRole("button", { name: NEW_BUTTON })).toBeNull();
  });
});

describe("the dialog of a new category", () => {
  it("says the name is required, keeps the dialog open and sends nothing", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Nenhuma categoria ativa.");

    const dialog = await openNewDialog(user);
    await user.click(within(dialog).getByRole("button", { name: ADD_BUTTON }));

    expect(within(dialog).getByText(REQUIRED)).toBeTruthy();
    expect(create).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog", { name: NEW_BUTTON })).toBeTruthy();
  });

  it("says a name already used inside the dialog, which stays open with the name typed", async () => {
    const user = userEvent.setup();
    create.mockImplementation(() =>
      Promise.reject(Object.assign(new Error("conflict"), { code: "CONFLICT" }))
    );
    renderPage();
    await screen.findByText("Nenhuma categoria ativa.");

    const dialog = await openNewDialog(user);
    await user.type(
      within(dialog).getByRole("textbox", { name: NAME_FIELD }),
      "Camisetas"
    );
    await user.click(within(dialog).getByRole("button", { name: ADD_BUTTON }));

    expect(
      await within(dialog).findByText(
        "Já existe uma categoria com esse nome nesta loja. Veja também Arquivadas e Excluídas. Nome de categoria excluída não pode ser usado de novo."
      )
    ).toBeTruthy();
    expect(
      (
        within(dialog).getByRole("textbox", {
          name: NAME_FIELD,
        }) as HTMLInputElement
      ).value
    ).toBe("Camisetas");
  });

  it("brings back what was typed when it is closed with Esc and opened again", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Nenhuma categoria ativa.");

    const dialog = await openNewDialog(user);
    await user.type(
      within(dialog).getByRole("textbox", { name: NAME_FIELD }),
      "Acessórios"
    );
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    const again = await openNewDialog(user);
    expect(
      (
        within(again).getByRole("textbox", {
          name: NAME_FIELD,
        }) as HTMLInputElement
      ).value
    ).toBe("Acessórios");
  });

  it("keeps the dialog open and the name typed on a click outside of it", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Nenhuma categoria ativa.");

    const dialog = await openNewDialog(user);
    await user.type(
      within(dialog).getByRole("textbox", { name: NAME_FIELD }),
      "Acessórios"
    );
    await user.click(document.body);

    const stillOpen = screen.getByRole("dialog", { name: NEW_BUTTON });
    expect(
      (
        within(stillOpen).getByRole("textbox", {
          name: NAME_FIELD,
        }) as HTMLInputElement
      ).value
    ).toBe("Acessórios");
  });

  it("throws what was typed away with 'Cancelar'", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Nenhuma categoria ativa.");

    const dialog = await openNewDialog(user);
    await user.type(
      within(dialog).getByRole("textbox", { name: NAME_FIELD }),
      "Acessórios"
    );
    await user.click(within(dialog).getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    const again = await openNewDialog(user);
    expect(
      (
        within(again).getByRole("textbox", {
          name: NAME_FIELD,
        }) as HTMLInputElement
      ).value
    ).toBe("");
    expect(create).not.toHaveBeenCalled();
  });
});

describe("renaming a category in the dialog", () => {
  beforeEach(() => {
    list.mockImplementation(() =>
      Promise.resolve({ categories: [category("Camisetas")] })
    );
  });

  it("opens with the current name, sends the new one, closes and says it", async () => {
    const user = userEvent.setup();
    rename.mockImplementation(({ name }: { name: string }) =>
      Promise.resolve({ category: category(name), changed: true })
    );
    renderPage();

    const dialog = await openRenameDialog(user, "Camisetas");
    const field = within(dialog).getByRole("textbox", { name: NAME_FIELD });
    expect((field as HTMLInputElement).value).toBe("Camisetas");
    await user.clear(field);
    await user.type(field, "Blusas");
    await user.click(within(dialog).getByRole("button", { name: SAVE_BUTTON }));

    await waitFor(() =>
      expect(rename).toHaveBeenCalledWith({
        id: CATEGORY_ID,
        name: "Blusas",
        organizationId,
      })
    );
    expect(
      await screen.findByText("Categoria “Blusas” renomeada.")
    ).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("changes nothing with 'Cancelar'", async () => {
    const user = userEvent.setup();
    renderPage();

    const dialog = await openRenameDialog(user, "Camisetas");
    const field = within(dialog).getByRole("textbox", { name: NAME_FIELD });
    await user.clear(field);
    await user.type(field, "Blusas");
    await user.click(within(dialog).getByRole("button", { name: "Cancelar" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(rename).not.toHaveBeenCalled();
    expect(screen.getByText("Camisetas")).toBeTruthy();
  });

  it("says a name already used inside the dialog and keeps it open", async () => {
    const user = userEvent.setup();
    rename.mockImplementation(() =>
      Promise.reject(Object.assign(new Error("conflict"), { code: "CONFLICT" }))
    );
    renderPage();

    const dialog = await openRenameDialog(user, "Camisetas");
    const field = within(dialog).getByRole("textbox", { name: NAME_FIELD });
    await user.clear(field);
    await user.type(field, "Calçados");
    await user.click(within(dialog).getByRole("button", { name: SAVE_BUTTON }));

    expect(
      await within(dialog).findByText(
        "Já existe uma categoria com esse nome nesta loja. Veja também Arquivadas e Excluídas. Nome de categoria excluída não pode ser usado de novo."
      )
    ).toBeTruthy();
    expect(
      screen.getByRole("dialog", { name: "Renomear categoria" })
    ).toBeTruthy();
  });

  it("gives the focus back to the menu of the row after a saved rename, once the list was read again", async () => {
    const user = userEvent.setup();
    rename.mockImplementation(({ name }: { name: string }) =>
      Promise.resolve({ category: category(name), changed: true })
    );
    renderPage();

    const dialog = await openRenameDialog(user, "Camisetas");
    const field = within(dialog).getByRole("textbox", { name: NAME_FIELD });
    await user.clear(field);
    await user.type(field, "Blusas");
    await user.click(within(dialog).getByRole("button", { name: SAVE_BUTTON }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: "Mais ações para Camisetas" })
      )
    );
  });

  it("brings back what was typed when it is closed with Esc and opened again from the same row", async () => {
    const user = userEvent.setup();
    renderPage();

    const dialog = await openRenameDialog(user, "Camisetas");
    const field = within(dialog).getByRole("textbox", { name: NAME_FIELD });
    await user.clear(field);
    await user.type(field, "Blusas");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    const again = await openRenameDialog(user, "Camisetas");
    expect(
      (
        within(again).getByRole("textbox", {
          name: NAME_FIELD,
        }) as HTMLInputElement
      ).value
    ).toBe("Blusas");
    expect(rename).not.toHaveBeenCalled();
  });

  it("puts the focus back in the field when the server refuses the name", async () => {
    const user = userEvent.setup();
    rename.mockImplementation(() =>
      Promise.reject(Object.assign(new Error("conflict"), { code: "CONFLICT" }))
    );
    renderPage();

    const dialog = await openRenameDialog(user, "Camisetas");
    const field = within(dialog).getByRole("textbox", { name: NAME_FIELD });
    await user.clear(field);
    await user.type(field, "Calçados");
    await user.click(within(dialog).getByRole("button", { name: SAVE_BUTTON }));

    await within(dialog).findByText(
      "Já existe uma categoria com esse nome nesta loja. Veja também Arquivadas e Excluídas. Nome de categoria excluída não pode ser usado de novo."
    );
    await waitFor(() => expect(document.activeElement).toBe(field));
  });

  it("gives the focus back to the menu of the row when it closes", async () => {
    const user = userEvent.setup();
    renderPage();

    const dialog = await openRenameDialog(user, "Camisetas");
    await user.click(within(dialog).getByRole("button", { name: "Cancelar" }));

    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: "Mais ações para Camisetas" })
      )
    );
  });
});

describe("the dialog of the new category gives the focus back", () => {
  it("to 'Nova categoria' when it closes, and starts in the field when it opens", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Nenhuma categoria ativa.");

    const dialog = await openNewDialog(user);
    await waitFor(() =>
      expect(document.activeElement).toBe(
        within(dialog).getByRole("textbox", { name: NAME_FIELD })
      )
    );
    await user.click(within(dialog).getByRole("button", { name: "Cancelar" }));

    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: NEW_BUTTON })
      )
    );
  });
});

describe("the title of the categories screen", () => {
  it("is the h1 of the page, drawn on a line of its own, when the screen stands alone", async () => {
    const { container } = renderPage();
    await screen.findByText("Nenhuma categoria ativa.");
    const title = screen.getByRole("heading", { level: 1, name: "Categorias" });
    expect(title.className).not.toContain("sr-only");
    expect(title.closest("[data-title-line]")?.className).not.toContain(
      "contents"
    );
    expect(container.querySelectorAll("h1")).toHaveLength(1);
  });

  it("carries its explanation in the (i) beside the name, not in a paragraph under it", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Nenhuma categoria ativa.");
    const phrase =
      "Agrupam os produtos do catálogo. As categorias de despesa ficam em Despesas.";
    expect(screen.queryByText(phrase)).toBeNull();
    const tip = screen.getByRole("button", { name: "Sobre Categorias" });
    expect(tip.parentElement).toBe(
      screen.getByRole("heading", { level: 1, name: "Categorias" })
        .parentElement
    );
    await user.click(tip);
    expect(await screen.findByText(phrase)).toBeTruthy();
  });

  it("keeps the (i) in the tab of Produtos, with the title for a screen reader only", async () => {
    renderPage(true);
    await screen.findByText("Nenhuma categoria ativa.");
    expect(
      screen.getByRole("button", { name: "Sobre Categorias" })
    ).toBeTruthy();
    expect(
      screen.queryByText(
        "Agrupam os produtos do catálogo. As categorias de despesa ficam em Despesas."
      )
    ).toBeNull();
  });

  it("puts the (i) in the container of the state filter, after it, in the tab of Produtos", async () => {
    const { container } = renderPage(true);
    await screen.findByText("Nenhuma categoria ativa.");
    const tip = screen.getByRole("button", { name: "Sobre Categorias" });
    const filter = screen.getByRole("tablist", {
      name: "Estado das categorias",
    });
    const row = tip.parentElement;
    expect(row?.contains(filter)).toBe(true);
    const order = [...(row?.children ?? [])];
    expect(order.indexOf(tip)).toBeGreaterThan(
      order.findIndex((child) => child.contains(filter))
    );
    const header = container.querySelector("header");
    expect(header?.contains(tip)).toBe(false);
    expect(header?.className).toBe("contents");
  });

  it("keeps the (i) beside the name, out of the filter row, when the title is drawn", async () => {
    renderPage();
    await screen.findByText("Nenhuma categoria ativa.");
    const tip = screen.getByRole("button", { name: "Sobre Categorias" });
    const filter = screen.getByRole("tablist", {
      name: "Estado das categorias",
    });
    expect(tip.parentElement?.contains(filter)).toBe(false);
  });

  it("stays only for a screen reader in the tab of Produtos, and its line takes no room", async () => {
    const { container } = renderPage(true);
    await screen.findByText("Nenhuma categoria ativa.");
    const title = screen.getByRole("heading", { level: 2, name: "Categorias" });
    expect(title.className).toContain("sr-only");
    expect(title.closest("[data-title-line]")?.className).toBe("contents");
    expect(container.querySelectorAll("h1")).toHaveLength(0);
  });
});

describe("the read of the categories list after a transient failure", () => {
  afterEach(() => {
    vi.useRealTimers();
    list.mockReset();
  });

  it.each([
    ["no answer from the Worker", () => new NoWorkerAnswerError("unproven")],
    ["a 503 with no reason", () => new ORPCError("SERVICE_UNAVAILABLE")],
  ])(
    "reads again after %s and shows the rows, with no load error",
    async (_name, failure) => {
      vi.useFakeTimers();
      list
        .mockRejectedValueOnce(failure())
        .mockResolvedValueOnce({ categories: [category("Acessórios")] });
      renderPage();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(2500);
      });

      expect(list).toHaveBeenCalledTimes(2);
      expect(screen.getByText("Acessórios")).toBeTruthy();
      expect(
        screen.queryByRole("button", { name: "Tentar novamente" })
      ).toBeNull();
      expect(screen.queryByRole("alert")).toBeNull();
    }
  );
});

describe("the read of the categories list", () => {
  it("hands the abort signal of the try to the list call", async () => {
    renderPage();

    await waitFor(() => expect(list).toHaveBeenCalledTimes(1));

    expect(list.mock.calls[0]?.[1]).toEqual({
      signal: expect.any(AbortSignal),
    });
  });
});

const NAME_TAKEN_PREFIX = /Já existe uma categoria/;

describe("a category that changed in another place", () => {
  const GONE =
    "Esta categoria foi excluída em outro lugar. A lista foi atualizada.";
  const refuse = (code: string, reason?: string) =>
    reason === undefined
      ? new ORPCError(code)
      : new ORPCError(code, { data: { reason } });

  async function openRowMenu(user: User, name: string, item: string) {
    await user.click(
      await screen.findByRole("button", { name: `Mais ações para ${name}` })
    );
    await user.click(await screen.findByRole("menuitem", { name: item }));
  }

  beforeEach(() => {
    list.mockImplementation(() =>
      Promise.resolve({ categories: [category("Camisetas")] })
    );
  });

  afterEach(() => {
    archive.mockReset();
    restore.mockReset();
    remove.mockReset();
    rename.mockReset();
  });

  async function renameTo(user: User, name: string) {
    const dialog = await openRenameDialog(user, "Camisetas");
    const field = within(dialog).getByRole("textbox", { name: NAME_FIELD });
    await user.clear(field);
    await user.type(field, name);
    await user.click(within(dialog).getByRole("button", { name: SAVE_BUTTON }));
    return { dialog, field };
  }

  it("renaming a deleted category says so in the dialog, keeps the name typed, and reads the list again", async () => {
    const user = userEvent.setup();
    rename.mockRejectedValue(refuse("CONFLICT", "category_deleted"));
    renderPage();

    const { dialog, field } = await renameTo(user, "Blusas");

    expect(await within(dialog).findByText(GONE)).toBeTruthy();
    expect(screen.queryByText(NAME_TAKEN_PREFIX)).toBeNull();
    expect(
      screen.getByRole("dialog", { name: "Renomear categoria" })
    ).toBeTruthy();
    expect((field as HTMLInputElement).value).toBe("Blusas");
    await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
  });

  it("archiving a category deleted elsewhere says so and the row leaves the list", async () => {
    const user = userEvent.setup();
    archive.mockRejectedValue(
      refuse("CONFLICT", "category_lifecycle_conflict")
    );
    let finishRead: (() => void) | undefined;
    list.mockImplementation(() =>
      archive.mock.calls.length === 0
        ? Promise.resolve({ categories: [category("Camisetas")] })
        : new Promise((resolve) => {
            finishRead = () => resolve({ categories: [] });
          })
    );
    renderPage();
    await openRowMenu(user, "Camisetas", "Arquivar");

    await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
    expect(screen.getByText("Camisetas")).toBeTruthy();
    finishRead?.();
    expect(await screen.findByText(GONE)).toBeTruthy();
    await waitFor(() => expect(screen.queryByText("Camisetas")).toBeNull());
    await act(async () => {
      await Promise.resolve();
    });
    expect(list).toHaveBeenCalledTimes(2);
  });

  it("restoring a category deleted elsewhere says so and reads the list again", async () => {
    const user = userEvent.setup();
    restore.mockRejectedValue(
      refuse("CONFLICT", "category_lifecycle_conflict")
    );
    list.mockImplementation((input: { status: string }) =>
      Promise.resolve({
        categories:
          input.status === "archived"
            ? [{ ...category("Camisetas"), status: "archived" }]
            : [],
      })
    );
    renderPage();
    await user.click(await screen.findByRole("tab", { name: "Arquivadas" }));
    await openRowMenu(user, "Camisetas", "Restaurar");

    expect(await screen.findByText(GONE)).toBeTruthy();
    await waitFor(() => expect(list).toHaveBeenCalledTimes(3));
  });

  it("deleting a category that does not exist any more says so and reads the list again", async () => {
    const user = userEvent.setup();
    remove.mockRejectedValue(refuse("NOT_FOUND"));
    renderPage();
    await openRowMenu(user, "Camisetas", "Excluir…");
    await user.click(
      await screen.findByRole("button", { name: "Excluir categoria" })
    );

    expect(
      await screen.findByText(
        "A categoria não existe mais nesta loja. A lista foi atualizada."
      )
    ).toBeTruthy();
    await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
  });

  it("a real name conflict keeps its text and does not read the list again", async () => {
    const user = userEvent.setup();
    rename.mockRejectedValue(refuse("CONFLICT", "category_name_conflict"));
    renderPage();

    const { dialog } = await renameTo(user, "Calçados");

    expect(
      await within(dialog).findByText(
        "Já existe uma categoria com esse nome nesta loja. Veja também Arquivadas e Excluídas. Nome de categoria excluída não pode ser usado de novo."
      )
    ).toBeTruthy();
    expect(list).toHaveBeenCalledTimes(1);
  });

  it("a conflict with no reason keeps its text and does not read the list again", async () => {
    const user = userEvent.setup();
    archive.mockRejectedValue(refuse("CONFLICT"));
    renderPage();
    await openRowMenu(user, "Camisetas", "Arquivar");

    expect(
      await screen.findByText(
        "O estado da categoria mudou. Atualize a lista e tente novamente."
      )
    ).toBeTruthy();
    expect(list).toHaveBeenCalledTimes(1);
  });

  it("deleting a category that products still use says to change their category or keep it archived and does not read the list again", async () => {
    const user = userEvent.setup();
    remove.mockRejectedValue(refuse("CONFLICT", "category_in_use"));
    renderPage();
    await openRowMenu(user, "Camisetas", "Excluir…");
    await user.click(
      await screen.findByRole("button", { name: "Excluir categoria" })
    );

    expect(
      await screen.findByText(
        "“Camisetas” não pode ser excluída: há produtos nela, e os excluídos também contam. Se não der para trocar a categoria deles, deixe-a arquivada."
      )
    ).toBeTruthy();
    expect(list).toHaveBeenCalledTimes(1);
  });

  it("refuses the removal of an archived category with the same sentence, and the row stays", async () => {
    const user = userEvent.setup();
    remove.mockRejectedValue(refuse("CONFLICT", "category_in_use"));
    list.mockImplementation((input: { status: string }) =>
      Promise.resolve({
        categories:
          input.status === "archived"
            ? [{ ...category("Camisetas"), status: "archived" }]
            : [],
      })
    );
    renderPage();
    await user.click(await screen.findByRole("tab", { name: "Arquivadas" }));
    await openRowMenu(user, "Camisetas", "Excluir…");
    await user.click(
      await screen.findByRole("button", { name: "Excluir categoria" })
    );

    expect(
      await screen.findByText(
        "“Camisetas” não pode ser excluída: há produtos nela, e os excluídos também contam. Se não der para trocar a categoria deles, deixe-a arquivada."
      )
    ).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Manter categoria" })
    ).toBeNull();
    expect(
      screen.getByRole("button", { name: "Mais ações para Camisetas" })
    ).toBeTruthy();
    expect(list).toHaveBeenCalledTimes(2);
  });

  it("removes a category no product uses and takes its row off the list", async () => {
    const user = userEvent.setup();
    remove.mockResolvedValue({
      category: { ...category("Camisetas"), status: "deleted" },
      changed: true,
    });
    list.mockImplementation(() =>
      Promise.resolve({
        categories:
          remove.mock.calls.length === 0 ? [category("Camisetas")] : [],
      })
    );
    renderPage();
    await openRowMenu(user, "Camisetas", "Excluir…");
    await user.click(
      await screen.findByRole("button", { name: "Excluir categoria" })
    );

    expect(
      await screen.findByText("Categoria “Camisetas” excluída.")
    ).toBeTruthy();
    expect(remove).toHaveBeenCalledWith({ id: CATEGORY_ID, organizationId });
    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: "Mais ações para Camisetas" })
      ).toBeNull()
    );
  });

  it("a write in doubt keeps its text and reads the list once", async () => {
    const user = userEvent.setup();
    archive.mockRejectedValue(refuse("SERVICE_UNAVAILABLE"));
    renderPage();
    await openRowMenu(user, "Camisetas", "Arquivar");

    expect(
      await screen.findByText(
        "A alteração não foi confirmada. Pode ter sido salva: confira antes de repetir."
      )
    ).toBeTruthy();
    await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
  });
});
