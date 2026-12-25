// @vitest-environment happy-dom
import { ORPCError } from "@orpc/client";
import type { CategoryReadModel } from "@polaris/contracts";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LazyScreen } from "../app-shell/lazy-screen";
import { ScreenTabs, type TabPanel } from "../app-shell/screen-tabs";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { hasUnsentWork } from "../lib/unsent-work";
import { CategoriesPage } from "./categories-page";

const api = vi.hoisted(() => ({
  create: vi.fn(),
  delete: vi.fn(),
  list: vi.fn(),
  rename: vi.fn(),
}));

vi.mock("../lib/orpc", () => ({ orpcClient: { category: api } }));
vi.mock("../lib/motion-level", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/motion-level")>()),
  useMotionLevel: () => "none" as const,
}));
vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionOnline: () => true,
}));

const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};
const bolsas: CategoryReadModel = {
  archivedAt: null,
  createdAt: "2026-10-14T12:00:00.000Z",
  deletedAt: null,
  id: "0199c2d0-0000-7000-8000-000000000041",
  name: "Bolsas",
  organizationId: ORGANIZATION.id,
  status: "active",
  updatedAt: "2026-10-14T12:00:00.000Z",
};
const NAME_FIELD = "Nome da categoria";

function screenOf(Screen: () => React.ReactNode): LazyScreen {
  return Object.assign(Screen, { reset: () => undefined });
}

const PANELS: readonly TabPanel[] = [
  { Screen: screenOf(() => <p>Lista de produtos</p>), value: "produtos" },
  { Screen: screenOf(CategoriesPage), value: "categorias" },
];

type User = ReturnType<typeof userEvent.setup>;

async function renderCategoriesTab() {
  window.history.replaceState(null, "", "/products?aba=categorias");
  render(
    <StaticOrganizationProvider organization={ORGANIZATION}>
      <ScreenTabs
        label="Produtos e categorias"
        panels={PANELS}
        screen="products"
        title="Produtos"
      />
    </StaticOrganizationProvider>
  );
  await screen.findByRole("button", { name: "Mais ações para Bolsas" });
  return userEvent.setup();
}

const field = () =>
  screen.getByRole("textbox", { name: NAME_FIELD }) as HTMLInputElement;

async function openNew(user: User) {
  await user.click(
    await screen.findByRole("button", { name: "Nova categoria" })
  );
  await screen.findByRole("dialog", { name: "Nova categoria" });
}

async function openRename(user: User) {
  await user.click(
    await screen.findByRole("button", { name: "Mais ações para Bolsas" })
  );
  await user.click(await screen.findByRole("menuitem", { name: "Renomear" }));
  await screen.findByRole("dialog", { name: "Renomear categoria" });
}

const gone = () =>
  waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

async function pressEscape(user: User) {
  await user.keyboard("{Escape}");
  await gone();
}

async function goToProductsAndBack(user: User) {
  await user.click(screen.getByRole("tab", { name: "Produtos" }));
  await screen.findByText("Lista de produtos");
  await user.click(screen.getByRole("tab", { name: "Categorias" }));
  await screen.findByRole("button", { name: "Mais ações para Bolsas" });
}

/** A screen that was let go is drawn again and reads its list again; one that was held is not. */
async function expectLetGo(user: User) {
  await waitFor(() => expect(hasUnsentWork()).toBe(false));
  const reads = api.list.mock.calls.length;
  await goToProductsAndBack(user);
  await waitFor(() => expect(api.list).toHaveBeenCalledTimes(reads + 1));
}

async function deleteBolsas(user: User) {
  await user.click(
    screen.getByRole("button", { name: "Mais ações para Bolsas" })
  );
  await user.click(await screen.findByRole("menuitem", { name: "Excluir…" }));
  await user.click(screen.getByRole("button", { name: "Excluir categoria" }));
}

beforeEach(() => {
  for (const mock of Object.values(api)) {
    mock.mockReset();
  }
  api.list.mockImplementation(({ status }: { status: string }) =>
    Promise.resolve({ categories: status === "active" ? [bolsas] : [] })
  );
  api.create.mockImplementation(({ name }: { name: string }) =>
    Promise.resolve({ ...bolsas, name })
  );
  api.rename.mockImplementation(({ name }: { name: string }) =>
    Promise.resolve({ category: { ...bolsas, name }, changed: true })
  );
  api.delete.mockImplementation(() =>
    Promise.resolve({ category: bolsas, changed: true })
  );
});

afterEach(cleanup);

const FORMS = [
  { initial: "", open: openNew, title: "novo" },
  { initial: "Bolsas", open: openRename, title: "edição" },
];

describe.each(FORMS)("o rascunho de categoria ($title) e as abas", (form) => {
  it("volta depois de Esc, aba Produtos e aba Categorias", async () => {
    const user = await renderCategoriesTab();
    await form.open(user);
    await user.type(field(), " de couro");
    await pressEscape(user);
    expect(hasUnsentWork()).toBe(true);

    await goToProductsAndBack(user);
    await form.open(user);

    expect(field().value).toBe(`${form.initial} de couro`);
  });

  it("Cancelar depois de reabrir solta a aba", async () => {
    const user = await renderCategoriesTab();
    await form.open(user);
    await user.type(field(), " de couro");
    await pressEscape(user);
    await form.open(user);
    await user.click(screen.getByRole("button", { name: "Cancelar" }));
    await gone();

    await expectLetGo(user);
    await form.open(user);
    expect(field().value).toBe(form.initial);
  });

  it("Esc sem digitar não segura a aba", async () => {
    const user = await renderCategoriesTab();
    await form.open(user);
    await pressEscape(user);

    await expectLetGo(user);
  });
});

describe("o que solta o rascunho guardado", () => {
  it("salvar a categoria nova solta a aba e o formulário novo abre vazio", async () => {
    const user = await renderCategoriesTab();
    await openNew(user);
    await user.type(field(), "Cintos");
    await pressEscape(user);
    await openNew(user);
    await user.click(
      screen.getByRole("button", { name: "Adicionar categoria" })
    );
    await gone();

    await expectLetGo(user);
    await openNew(user);
    expect(field().value).toBe("");
  });

  it("salvar a categoria renomeada solta a aba", async () => {
    const user = await renderCategoriesTab();
    await openRename(user);
    await user.type(field(), " de couro");
    await user.click(screen.getByRole("button", { name: "Salvar alterações" }));
    await gone();

    await expectLetGo(user);
  });

  it("excluir a categoria do rascunho solta a aba: não há mais onde reabri-lo", async () => {
    const user = await renderCategoriesTab();
    await openRename(user);
    await user.type(field(), " de couro");
    await pressEscape(user);
    await deleteBolsas(user);

    await waitFor(() => expect(api.delete).toHaveBeenCalledTimes(1));
    await expectLetGo(user);
  });

  it("excluir a categoria não solta o rascunho de uma categoria nova", async () => {
    const user = await renderCategoriesTab();
    await openNew(user);
    await user.type(field(), "Cintos");
    await pressEscape(user);
    await deleteBolsas(user);
    await waitFor(() => expect(api.delete).toHaveBeenCalledTimes(1));

    await goToProductsAndBack(user);
    await openNew(user);
    expect(field().value).toBe("Cintos");
  });
});

describe("a recusa que diz que a categoria sumiu", () => {
  const refusal = (code: string, reason?: string) =>
    new ORPCError(code, { data: { reason } });

  it.each([
    { code: "CONFLICT", reason: "category_deleted" },
    { code: "NOT_FOUND", reason: undefined },
  ])(
    "renomear recusado ($code) não segura a aba, nem digitando depois",
    async ({ code, reason }) => {
      api.rename.mockRejectedValue(refusal(code, reason));
      const user = await renderCategoriesTab();
      await openRename(user);
      await user.type(field(), " de couro");
      await user.click(
        screen.getByRole("button", { name: "Salvar alterações" })
      );
      await screen.findByRole("alert");
      await user.type(field(), " cru");
      await pressEscape(user);

      await expectLetGo(user);
    }
  );

  it("excluir recusado porque ela já não existe solta a aba", async () => {
    api.delete.mockRejectedValue(refusal("NOT_FOUND"));
    const user = await renderCategoriesTab();
    await openRename(user);
    await user.type(field(), " de couro");
    await pressEscape(user);
    await deleteBolsas(user);

    await expectLetGo(user);
  });

  it("nome repetido não solta: a categoria existe e o rascunho volta", async () => {
    api.rename.mockRejectedValue(refusal("CONFLICT", "category_name_conflict"));
    const user = await renderCategoriesTab();
    await openRename(user);
    await user.type(field(), " de couro");
    await user.click(screen.getByRole("button", { name: "Salvar alterações" }));
    await screen.findByRole("alert");
    await pressEscape(user);
    await goToProductsAndBack(user);
    await openRename(user);

    expect(field().value).toBe("Bolsas de couro");
  });
});

describe("o filtro de estado", () => {
  it("Ativas, Arquivadas e a volta pelas duas abas guardam o rascunho", async () => {
    const user = await renderCategoriesTab();
    await openNew(user);
    await user.type(field(), "Cintos");
    await pressEscape(user);
    await user.click(screen.getByRole("tab", { name: "Arquivadas" }));
    await screen.findByText("Nenhuma categoria arquivada.");
    await user.click(screen.getByRole("tab", { name: "Produtos" }));
    await user.click(screen.getByRole("tab", { name: "Categorias" }));
    await user.click(screen.getByRole("tab", { name: "Ativas" }));
    await openNew(user);

    expect(field().value).toBe("Cintos");
  });
});
