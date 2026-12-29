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
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { categoryRefusalMessage } from "./categories-model";
import { CategoriesPage } from "./categories-page";

const api = vi.hoisted(() => ({
  archive: vi.fn(),
  list: vi.fn(),
  restore: vi.fn(),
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

type Status = CategoryReadModel["status"];

function category(
  name: string,
  suffix: string,
  status: Status = "active"
): CategoryReadModel {
  return {
    archivedAt: status === "archived" ? "2026-10-14T12:00:00.000Z" : null,
    createdAt: "2026-10-14T12:00:00.000Z",
    deletedAt: null,
    id: `0199c2d0-0000-7000-8000-0000000000${suffix}`,
    name,
    organizationId: "org_1",
    status,
    updatedAt: "2026-10-14T12:00:00.000Z",
  };
}

const shirts = category("Camisetas", "41");
const socks = category("Meias", "43");

interface Held {
  refuse: () => Promise<void>;
  succeed: () => Promise<void>;
}

/** Holds the command of `mock` until the test answers it. */
function hold(mock: typeof api.archive, result: CategoryReadModel): Held {
  let resolve: (value: unknown) => void = () => undefined;
  let reject: (cause: unknown) => void = () => undefined;
  mock.mockReturnValue(
    new Promise((onDone, onFail) => {
      resolve = onDone;
      reject = onFail;
    })
  );
  return {
    refuse: () =>
      act(() => {
        reject(new ORPCError("NOT_FOUND"));
        return Promise.resolve();
      }),
    succeed: () =>
      act(() => {
        resolve({ category: result, changed: true });
        return Promise.resolve();
      }),
  };
}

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
  await screen.findByRole("button", { name: "Mais ações para Meias" });
  return userEvent.setup();
}

type User = ReturnType<typeof userEvent.setup>;

const button = (name: string) =>
  screen.getByRole<HTMLButtonElement>("button", { name });
const menuOf = (of: CategoryReadModel) => button(`Mais ações para ${of.name}`);
const dialog = () => screen.getByRole("dialog", { name: "Renomear categoria" });
const field = () =>
  screen.getByRole<HTMLInputElement>("textbox", { name: "Nome da categoria" });
// `hidden`: the open dialog takes the page out of the accessibility tree
const title = () =>
  screen.getByRole("heading", { hidden: true, name: "Categorias" });

/** Lets the effects and the timers of the dialog and of the focus run. */
const settle = () =>
  act(() => new Promise<void>((done) => setTimeout(done, 50)));

async function rowAction(user: User, of: CategoryReadModel, item: string) {
  await user.click(menuOf(of));
  await user.click(await screen.findByRole("menuitem", { name: item }));
}

async function openRename(user: User, of: CategoryReadModel) {
  await rowAction(user, of, "Renomear");
  await screen.findByRole("dialog", { name: "Renomear categoria" });
  await waitFor(() =>
    expect(dialog().contains(document.activeElement)).toBe(true)
  );
}

const closed = () =>
  waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

/** Types a name and closes with Esc: the field is off while a command runs, so this is how text is there before. */
async function leaveDraft(user: User, of: CategoryReadModel, more: string) {
  await openRename(user, of);
  await user.type(field(), more);
  await user.keyboard("{Escape}");
  await closed();
}

// the whole screen in a DOM is slow on a loaded machine
configure({ asyncUtilTimeout: 10_000 });

beforeEach(() => {
  api.archive.mockReset();
  api.restore.mockReset();
  api.list.mockReset();
  api.list.mockResolvedValue({ categories: [shirts, socks] });
});

afterEach(cleanup);

describe("Categorias: a resposta chega com a janela de outra linha aberta", {
  timeout: 30_000,
}, () => {
  it("o sucesso não tira o foco da janela e o nome digitado fica", async () => {
    const answer = hold(api.archive, category("Camisetas", "41", "archived"));
    const user = await renderPage();
    await leaveDraft(user, socks, " de algodão");
    await rowAction(user, shirts, "Arquivar");
    await openRename(user, socks);
    const held = document.activeElement;
    // the field is off while the command runs, so the focus waits on the close button
    expect(held).toBe(button("Fechar"));
    api.list.mockResolvedValue({ categories: [socks] });

    await answer.succeed();
    await settle();

    expect(document.activeElement).toBe(held);
    expect(dialog().contains(held)).toBe(true);
    expect(field().value).toBe("Meias de algodão");
    await user.type(field(), " cru");
    expect(field().value).toBe("Meias de algodão cru");
    expect(screen.getByText("Categoria “Camisetas” arquivada.")).toBeTruthy();
  });

  it("a recusa não tira o foco da janela, e o erro está na página ao fechar", async () => {
    const answer = hold(api.archive, shirts);
    const user = await renderPage();
    await leaveDraft(user, socks, " de algodão");
    await rowAction(user, shirts, "Arquivar");
    await openRename(user, socks);
    const held = document.activeElement;

    await answer.refuse();
    await settle();

    expect(document.activeElement).toBe(held);
    expect(dialog().contains(held)).toBe(true);
    expect(field().value).toBe("Meias de algodão");
    await user.click(button("Cancelar"));
    await closed();
    expect(screen.getByRole("alert").textContent).toBe(
      categoryRefusalMessage(new ORPCError("NOT_FOUND"), "archive", true)
    );
    await waitFor(() => expect(document.activeElement).toBe(menuOf(socks)));
  });

  it("ao fechar depois da resposta, o foco volta ao menu da linha que abriu", async () => {
    const answer = hold(api.archive, category("Camisetas", "41", "archived"));
    const user = await renderPage();
    await rowAction(user, shirts, "Arquivar");
    await openRename(user, socks);
    api.list.mockResolvedValue({ categories: [socks] });
    await answer.succeed();
    await settle();

    await user.click(button("Cancelar"));
    await closed();

    await waitFor(() => expect(document.activeElement).toBe(menuOf(socks)));
  });

  it.each(["Ativas", "Arquivadas"] as const)(
    "em %s, fechar com a lista ainda sendo relida leva o foco ao título",
    async (tab) => {
      const status = tab === "Ativas" ? "active" : "archived";
      const first = category("Camisetas", "41", status);
      const second = category("Meias", "43", status);
      api.list.mockResolvedValue({ categories: [first, second] });
      const restoring = tab === "Arquivadas";
      const answer = hold(restoring ? api.restore : api.archive, first);
      const user = await renderPage();
      if (restoring) {
        await user.click(screen.getByRole("tab", { name: tab }));
        await screen.findByRole("button", { name: "Mais ações para Meias" });
      }
      await rowAction(user, first, restoring ? "Restaurar" : "Arquivar");
      await openRename(user, second);
      api.list.mockReturnValue(new Promise(() => undefined));
      await answer.succeed();
      await settle();
      expect(dialog().contains(document.activeElement)).toBe(true);

      await user.click(button("Cancelar"));
      await closed();

      await waitFor(() => expect(document.activeElement).toBe(title()));
    }
  );

  it("com a janela já fechada, o foco vai ao aviso", async () => {
    const answer = hold(api.archive, category("Camisetas", "41", "archived"));
    const user = await renderPage();
    await openRename(user, socks);
    await user.click(button("Cancelar"));
    await closed();
    await rowAction(user, shirts, "Arquivar");

    await answer.succeed();

    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("group", { name: "Categoria “Camisetas” arquivada." })
      )
    );
  });
});
