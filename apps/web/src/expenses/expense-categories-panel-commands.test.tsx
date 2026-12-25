// @vitest-environment happy-dom
import type { ExpenseCategoryReadModel } from "@polaris/contracts";
import {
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
import type { ExpenseCategoriesState } from "./use-expense-categories";

vi.setConfig({ testTimeout: 20_000 });
configure({ asyncUtilTimeout: 10_000 });

const ARCHIVED_EMPTY = "Nenhuma categoria arquivada.";
const ALL_ARCHIVED = "Todas as categorias estão arquivadas.";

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

const noop = () => undefined;
const reloaded = () => Promise.resolve(true);

function renderPanel(
  state: Partial<ExpenseCategoriesState> = {},
  onReload: () => Promise<boolean> = reloaded
) {
  render(
    <ExpenseCategoriesPanel
      onReload={onReload}
      onUpsert={noop}
      organizationId="org_1"
      state={{
        categories: [category("Frete", 3), category("Aluguel", 1)],
        error: null,
        isLoading: false,
        ...state,
      }}
    />
  );
}

/** The read after a conflict brings the category one version ahead, as another tab left it. */
function ReadAgain() {
  const [version, setVersion] = useState(3);
  const onReload = useCallback(() => {
    setVersion(4);
    return Promise.resolve(true);
  }, []);
  return (
    <ExpenseCategoriesPanel
      onReload={onReload}
      onUpsert={noop}
      organizationId="org_1"
      state={{
        categories: [category("Frete", version)],
        error: null,
        isLoading: false,
      }}
    />
  );
}

type User = ReturnType<typeof userEvent.setup>;

const button = (name: string) =>
  screen.getByRole<HTMLButtonElement>("button", { name });

async function chooseFromFrete(user: User, item: string) {
  await user.click(button("Mais ações para Frete"));
  await user.click(
    await screen.findByRole("menuitem", { name: `${item} categoria Frete` })
  );
}

async function typeNewName(user: User) {
  await chooseFromFrete(user, "Renomear");
  const field = await screen.findByLabelText("Nome da categoria");
  await user.clear(field);
  await user.type(field, "Entregas");
  await user.click(button("Salvar alterações"));
}

beforeEach(() => {
  api.archiveCategory.mockReturnValue(new Promise(noop));
  api.renameCategory.mockReturnValue(new Promise(noop));
});

afterEach(() => {
  cleanup();
  api.archiveCategory.mockReset();
  api.renameCategory.mockReset();
});

describe("o que os comandos de categoria enviam", () => {
  it("arquivar envia a versão da categoria em tela", async () => {
    const user = userEvent.setup();
    renderPanel();

    await chooseFromFrete(user, "Arquivar");

    expect(api.archiveCategory).toHaveBeenCalledWith(
      expect.objectContaining({ expectedVersion: 3, id: "id-Frete" })
    );
  });

  it("renomear envia a versão da categoria em tela", async () => {
    const user = userEvent.setup();
    renderPanel();

    await typeNewName(user);

    expect(api.renameCategory).toHaveBeenCalledWith(
      expect.objectContaining({ expectedVersion: 3, name: "Entregas" })
    );
  });

  it("depois de um conflito, salvar de novo usa a versão recém-lida", async () => {
    api.renameCategory.mockRejectedValue(
      Object.assign(new Error("changed"), { code: "CONFLICT", status: 409 })
    );
    const user = userEvent.setup();
    render(<ReadAgain />);
    await typeNewName(user);
    await waitFor(() =>
      expect(button("Salvar alterações").disabled).toBe(false)
    );

    await user.click(button("Salvar alterações"));

    expect(api.renameCategory).toHaveBeenLastCalledWith(
      expect.objectContaining({ expectedVersion: 4 })
    );
  });
});

describe("Categorias enquanto um comando corre", () => {
  it("o menu das outras linhas e Nova categoria ficam desligados", async () => {
    const user = userEvent.setup();
    renderPanel();

    await chooseFromFrete(user, "Arquivar");

    await waitFor(() =>
      expect(button("Mais ações para Aluguel").disabled).toBe(true)
    );
    expect(button("Nova categoria").disabled).toBe(true);
  });

  it("o filtro Ativas | Arquivadas não troca a lista", async () => {
    const user = userEvent.setup();
    renderPanel();
    await chooseFromFrete(user, "Arquivar");
    await waitFor(() => expect(button("Nova categoria").disabled).toBe(true));

    await user.click(screen.getByRole("tab", { name: "Arquivadas" }));

    expect(
      screen.getByRole("tab", { name: "Ativas" }).getAttribute("aria-selected")
    ).toBe("true");
    expect(screen.getByText("Aluguel")).toBeTruthy();
  });

  it("o formulário diz Salvando… e não envia o nome duas vezes", async () => {
    const user = userEvent.setup();
    renderPanel();
    await typeNewName(user);

    const submit = await screen.findByRole<HTMLButtonElement>("button", {
      name: "Salvando…",
    });
    await user.click(submit);

    expect(submit.disabled).toBe(true);
    expect(api.renameCategory).toHaveBeenCalledTimes(1);
  });
});

describe("a parte Categorias sem linhas novas para mostrar", () => {
  it("relendo por cima das categorias, não desenha o esqueleto por cima delas", () => {
    renderPanel({ isLoading: true });

    expect(screen.getByText("Frete")).toBeTruthy();
    expect(screen.queryByText("Categorias de despesa")).toBeNull();
  });

  it("não afirma que não há arquivadas enquanto ainda lê", async () => {
    const user = userEvent.setup();
    renderPanel({ isLoading: true });

    const archived = screen.getByRole("tab", { name: "Arquivadas" });
    await user.click(archived);

    expect(archived.getAttribute("aria-selected")).toBe("true");
    expect(screen.queryByText(ARCHIVED_EMPTY)).toBeNull();
  });

  it("sem categoria alguma, porque a leitura falhou, não diz que estão arquivadas", () => {
    renderPanel({ categories: [], error: "Não foi possível carregar." });

    expect(screen.queryByText(ALL_ARCHIVED)).toBeNull();
  });
});
