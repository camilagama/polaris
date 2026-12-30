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
import { CategoriesPage } from "./categories-page";

const api = vi.hoisted(() => ({
  archive: vi.fn(),
  create: vi.fn(),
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

const shirts: CategoryReadModel = {
  archivedAt: null,
  createdAt: "2026-10-14T12:00:00.000Z",
  deletedAt: null,
  id: "0199c2d0-0000-7000-8000-000000000041",
  name: "Camisetas",
  organizationId: "org_1",
  status: "active",
  updatedAt: "2026-10-14T12:00:00.000Z",
};

const NAME_TAKEN =
  "Já existe uma categoria com esse nome nesta loja. Veja também Arquivadas e Excluídas. Nome de categoria excluída não pode ser usado de novo.";
const ADDED = "Categoria “Bonés” adicionada.";
const RETRY = "Tentar novamente";

type User = ReturnType<typeof userEvent.setup>;

const nameTaken = () =>
  new ORPCError("CONFLICT", { data: { reason: "category_name_conflict" } });

const never = () => new Promise<never>(() => undefined);

async function renderPage() {
  render(
    <StaticOrganizationProvider
      organization={{
        id: "org_1",
        name: "Loja do teste",
        role: "owner",
        timezone: "America/Sao_Paulo",
      }}
    >
      <CategoriesPage />
    </StaticOrganizationProvider>
  );
  await screen.findByRole("button", { name: "Mais ações para Camisetas" });
  return userEvent.setup();
}

const button = (name: string) =>
  screen.getByRole<HTMLButtonElement>("button", { name });

const field = () =>
  screen.getByRole<HTMLInputElement>("textbox", { name: "Nome da categoria" });

const closed = () =>
  waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

async function openNew(user: User) {
  await user.click(button("Nova categoria"));
  await screen.findByRole("dialog", { name: "Nova categoria" });
}

async function add(user: User, name: string) {
  await openNew(user);
  await user.type(field(), name);
  await user.click(button("Adicionar categoria"));
}

async function rowAction(user: User, item: string) {
  await user.click(button("Mais ações para Camisetas"));
  await user.click(await screen.findByRole("menuitem", { name: item }));
}

async function openRename(user: User) {
  await rowAction(user, "Renomear");
  await screen.findByRole("dialog", { name: "Renomear categoria" });
}

// the whole screen in a DOM is slow on a loaded machine
configure({ asyncUtilTimeout: 10_000 });

beforeEach(() => {
  for (const mock of Object.values(api)) {
    mock.mockReset();
  }
  api.list.mockResolvedValue({ categories: [shirts] });
  api.create.mockImplementation(({ name }: { name: string }) =>
    Promise.resolve({ ...shirts, name })
  );
  api.archive.mockResolvedValue({ category: shirts, changed: true });
});

afterEach(cleanup);

describe("enquanto a categoria é salva", { timeout: 30_000 }, () => {
  it("renomear mostra 'Salvando…', trava o campo e os botões e Esc não fecha", async () => {
    api.rename.mockImplementation(never);
    const user = await renderPage();
    await openRename(user);
    await user.type(field(), " lisas");
    await user.click(button("Salvar alterações"));

    expect(button("Salvando…").disabled).toBe(true);
    expect(button("Cancelar").disabled).toBe(true);
    expect(field().disabled).toBe(true);
    await user.keyboard("{Escape}");

    expect(
      screen.getByRole("dialog", { name: "Renomear categoria" })
    ).toBeTruthy();
    expect(api.rename).toHaveBeenCalledTimes(1);
  });

  it("um toque em 'Adicionar' durante o fechamento por 'Cancelar' não cria nada", async () => {
    const user = await renderPage();
    await openNew(user);
    await user.type(field(), "Bonés");
    // the popup stays on the page while its exit animation runs, as in a browser
    let finish: () => void = () => undefined;
    const finished = new Promise<void>((resolve) => {
      finish = resolve;
    });
    Object.defineProperty(screen.getByRole("dialog"), "getAnimations", {
      configurable: true,
      value: () => [{ finished, pending: false, playState: "running" }],
    });
    const submit = button("Adicionar categoria");
    const form = submit.closest("form") as HTMLFormElement;

    await user.click(button("Cancelar"));
    expect(form.isConnected).toBe(true);
    await act(async () => form.requestSubmit());

    expect(api.create).not.toHaveBeenCalled();
    await act(async () => finish());
  });
});

describe("a resposta de uma tentativa anterior não sobra na tela", {
  timeout: 30_000,
}, () => {
  it("o erro do nome repetido sai ao abrir o formulário de novo", async () => {
    api.create.mockRejectedValue(nameTaken());
    const user = await renderPage();
    await add(user, "Camisetas");
    await screen.findByText(NAME_TAKEN);
    await user.click(button("Cancelar"));
    await closed();

    await openNew(user);

    expect(screen.queryByText(NAME_TAKEN)).toBeNull();
  });

  it("o erro sai quando o nome corrigido é enviado", async () => {
    api.create.mockRejectedValueOnce(nameTaken()).mockImplementation(never);
    const user = await renderPage();
    await add(user, "Camisetas");
    await screen.findByText(NAME_TAKEN);

    await user.type(field(), " lisas");
    await user.click(button("Adicionar categoria"));

    expect(screen.queryByText(NAME_TAKEN)).toBeNull();
  });

  it("o 'adicionada' da anterior sai quando a seguinte é recusada", async () => {
    const user = await renderPage();
    await add(user, "Bonés");
    await screen.findByText(ADDED);
    await closed();
    api.create.mockRejectedValue(nameTaken());

    await add(user, "Camisetas");
    await screen.findByText(NAME_TAKEN);

    expect(screen.queryByText(ADDED)).toBeNull();
  });

  it("trocar o filtro tira o aviso do que foi feito no anterior", async () => {
    const user = await renderPage();
    await rowAction(user, "Arquivar");
    const notice = "Categoria “Camisetas” arquivada.";
    await screen.findByText(notice);

    await user.click(screen.getByRole("tab", { name: "Arquivadas" }));

    expect(screen.queryByText(notice)).toBeNull();
  });
});

describe("o que a tela diz e mostra depois de um comando", {
  timeout: 30_000,
}, () => {
  it("arquivar leva o foco ao aviso do resultado", async () => {
    const user = await renderPage();

    await rowAction(user, "Arquivar");

    const notice = await screen.findByText("Categoria “Camisetas” arquivada.");
    await waitFor(() => {
      expect(document.activeElement).not.toBe(document.body);
      expect(document.activeElement?.contains(notice)).toBe(true);
    });
  });

  it("renomear sem mudar o nome diz que nada mudou", async () => {
    api.rename.mockResolvedValue({ category: shirts, changed: false });
    const user = await renderPage();
    await openRename(user);

    await user.click(button("Salvar alterações"));

    expect(await screen.findByText("Nada mudou.")).toBeTruthy();
    expect(screen.queryByText("Categoria “Camisetas” renomeada.")).toBeNull();
  });

  it("depois de salvar, trocar o filtro não mostra as ativas como se fossem arquivadas", async () => {
    const user = await renderPage();
    await add(user, "Bonés");
    await screen.findByText(ADDED);
    await closed();
    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(2));
    api.list.mockImplementation(never);

    await user.click(screen.getByRole("tab", { name: "Arquivadas" }));

    expect(screen.queryByText("Camisetas")).toBeNull();
    expect(document.querySelector('[data-state="loading"]')).not.toBeNull();
  });

  it("escrita sem confirmação com a lista em erro: a releitura que dá certo tira o erro", async () => {
    api.list
      .mockReset()
      .mockRejectedValueOnce(new ORPCError("FORBIDDEN"))
      .mockResolvedValue({ categories: [shirts] });
    api.create.mockRejectedValue(new ORPCError("SERVICE_UNAVAILABLE"));
    render(
      <StaticOrganizationProvider
        organization={{
          id: "org_1",
          name: "Loja do teste",
          role: "owner",
          timezone: "America/Sao_Paulo",
        }}
      >
        <CategoriesPage />
      </StaticOrganizationProvider>
    );
    const user = userEvent.setup();
    await screen.findByRole("button", { name: RETRY });

    await add(user, "Bonés");

    const dialog = screen.getByRole("dialog");
    expect(
      await within(dialog).findByText(
        "A alteração não foi confirmada. Pode ter sido salva: confira antes de repetir."
      )
    ).toBeTruthy();
    await user.click(button("Cancelar"));
    await closed();
    expect(await screen.findByText("Camisetas")).toBeTruthy();
    expect(screen.queryByRole("button", { name: RETRY })).toBeNull();
  });
});
