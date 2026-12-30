// @vitest-environment happy-dom
import { ORPCError } from "@orpc/client";
import type { CategoryReadModel } from "@polaris/contracts";
import {
  cleanup,
  configure,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { ACCESS_DENIED_TEXT } from "../lib/rpc-error";
import { CategoriesPage } from "./categories-page";

const api = vi.hoisted(() => ({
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

function category(name: string, suffix = "41"): CategoryReadModel {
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

const NOTHING = "Nada mudou.";
const IN_DOUBT =
  "A alteração não foi confirmada. Pode ter sido salva: confira antes de repetir.";

type User = ReturnType<typeof userEvent.setup>;

const button = (name: string) =>
  screen.getByRole<HTMLButtonElement>("button", { name });

const field = () =>
  screen.getByRole<HTMLInputElement>("textbox", { name: "Nome da categoria" });

const closed = () =>
  waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

async function renderPage() {
  render(
    <StaticOrganizationProvider organization={ORGANIZATION}>
      <CategoriesPage />
    </StaticOrganizationProvider>
  );
  await screen.findByRole("button", { name: "Mais ações para Camisetas" });
  return userEvent.setup();
}

async function openRename(user: User, name = "Camisetas") {
  await user.click(
    await screen.findByRole("button", { name: `Mais ações para ${name}` })
  );
  await user.click(await screen.findByRole("menuitem", { name: "Renomear" }));
  await screen.findByRole("dialog", { name: "Renomear categoria" });
}

async function typeName(user: User, name: string) {
  await user.clear(field());
  await user.type(field(), name);
}

const save = (user: User) => user.click(button("Salvar alterações"));

async function sendWithoutAnswer(
  user: User,
  cause: unknown = new ORPCError("SERVICE_UNAVAILABLE")
) {
  api.rename.mockRejectedValueOnce(cause);
  await openRename(user);
  await typeName(user, "Blusas");
  await save(user);
  await screen.findByText(IN_DOUBT);
}

const sentNames = () => api.rename.mock.calls.map(([input]) => input.name);

// the whole screen in a DOM is slow on a loaded machine
configure({ asyncUtilTimeout: 10_000 });

beforeEach(() => {
  api.list.mockReset();
  api.rename.mockReset();
  api.list.mockResolvedValue({ categories: [category("Camisetas")] });
  api.rename.mockImplementation(({ name }: { name: string }) =>
    Promise.resolve({ category: category(name), changed: true })
  );
});

afterEach(cleanup);

describe("renomear categoria sem mudar o nome", { timeout: 30_000 }, () => {
  it("não envia, fecha, diz 'Nada mudou.' e relê a lista", async () => {
    const user = await renderPage();
    await openRename(user);
    const readsBefore = api.list.mock.calls.length;

    await save(user);

    await closed();
    expect(await screen.findByText(NOTHING)).toBeTruthy();
    await waitFor(() =>
      expect(api.list.mock.calls.length).toBe(readsBefore + 1)
    );
    expect(api.rename).not.toHaveBeenCalled();
  });

  it("deixa o nome que outro aparelho gravou e o mostra na lista relida", async () => {
    const user = await renderPage();
    await openRename(user);
    api.list.mockResolvedValue({ categories: [category("Regatas")] });

    await save(user);

    expect(
      await screen.findByRole("button", { name: "Mais ações para Regatas" })
    ).toBeTruthy();
    expect(screen.getByText(NOTHING)).toBeTruthy();
    expect(api.rename).not.toHaveBeenCalled();
  });

  it("com o rascunho reaberto, compara com o nome de quando o diálogo abriu", async () => {
    const user = await renderPage();
    await openRename(user);
    await typeName(user, "Blusas");
    await user.keyboard("{Escape}");
    await closed();

    api.list.mockResolvedValue({ categories: [category("Regatas")] });
    await user.click(screen.getByRole("tab", { name: "Arquivadas" }));
    await user.click(screen.getByRole("tab", { name: "Ativas" }));
    await openRename(user, "Regatas");
    expect(field().value).toBe("Blusas");
    await typeName(user, "Regatas");
    await save(user);

    await closed();
    expect(await screen.findByText(NOTHING)).toBeTruthy();
    expect(api.rename).not.toHaveBeenCalled();
  });

  it("não envia quando só há espaços a mais nas pontas", async () => {
    const user = await renderPage();
    await openRename(user);
    await typeName(user, "  Camisetas  ");

    await save(user);

    await closed();
    expect(await screen.findByText(NOTHING)).toBeTruthy();
    expect(api.rename).not.toHaveBeenCalled();
  });

  it("envia quando só as maiúsculas mudam", async () => {
    const user = await renderPage();
    await openRename(user);
    await typeName(user, "CAMISETAS");

    await save(user);

    await closed();
    expect(sentNames()).toEqual(["CAMISETAS"]);
    expect(screen.queryByText(NOTHING)).toBeNull();
  });

  it("uma recusa não faz o nome antigo ser enviado", async () => {
    api.rename.mockRejectedValueOnce(
      new ORPCError("CONFLICT", {
        data: { reason: "category_name_conflict" },
      })
    );
    const user = await renderPage();
    await openRename(user);
    await typeName(user, "Blusas");
    await save(user);
    await screen.findByText(
      "Já existe uma categoria com esse nome nesta loja. Veja também Arquivadas e Excluídas. Nome de categoria excluída não pode ser usado de novo."
    );

    await typeName(user, "Camisetas");
    await save(user);

    await closed();
    expect(await screen.findByText(NOTHING)).toBeTruthy();
    expect(sentNames()).toEqual(["Blusas"]);
  });
});

describe("renomear depois de um envio sem resposta", {
  timeout: 30_000,
}, () => {
  it.each([
    ["um 503", new ORPCError("SERVICE_UNAVAILABLE")],
    ["a conexão que cai", new TypeError("Failed to fetch")],
  ])(
    "depois de %s, envia o nome antigo digitado de volta",
    async (_, cause) => {
      const user = await renderPage();
      await sendWithoutAnswer(user, cause);

      await typeName(user, "Camisetas");
      await save(user);

      await closed();
      expect(sentNames()).toEqual(["Blusas", "Camisetas"]);
      expect(screen.queryByText(NOTHING)).toBeNull();
    }
  );

  it("envia também depois de 'Cancelar' e de abrir o diálogo de novo", async () => {
    const user = await renderPage();
    await sendWithoutAnswer(user);
    await user.click(button("Cancelar"));
    await closed();

    await openRename(user);
    await save(user);

    await closed();
    expect(sentNames()).toEqual(["Blusas", "Camisetas"]);
  });

  it("continua enviando quando a tentativa seguinte é recusada", async () => {
    const user = await renderPage();
    await sendWithoutAnswer(user);
    api.rename.mockRejectedValueOnce(new ORPCError("FORBIDDEN"));
    await typeName(user, "Camisetas");
    await save(user);
    await screen.findByText(ACCESS_DENIED_TEXT);

    await save(user);

    await closed();
    expect(sentNames()).toEqual(["Blusas", "Camisetas", "Camisetas"]);
  });

  it("volta a não enviar depois que um envio deu certo", async () => {
    const user = await renderPage();
    await sendWithoutAnswer(user);
    await typeName(user, "Camisetas");
    await save(user);
    await closed();

    await openRename(user);
    await save(user);

    await closed();
    expect(await screen.findByText(NOTHING)).toBeTruthy();
    expect(sentNames()).toEqual(["Blusas", "Camisetas"]);
  });

  it("não faz outra categoria enviar o próprio nome", async () => {
    api.list.mockResolvedValue({
      categories: [category("Camisetas"), category("Bonés", "42")],
    });
    const user = await renderPage();
    await sendWithoutAnswer(user);
    await user.click(button("Cancelar"));
    await closed();

    await openRename(user, "Bonés");
    await save(user);

    await closed();
    expect(await screen.findByText(NOTHING)).toBeTruthy();
    expect(sentNames()).toEqual(["Blusas"]);
  });
});
