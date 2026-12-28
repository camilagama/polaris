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
import { CategoriesPage } from "./categories-page";

const api = vi.hoisted(() => ({
  archive: vi.fn(),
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

function category(name: string, suffix: string): CategoryReadModel {
  return {
    archivedAt: null,
    createdAt: "2026-10-14T12:00:00.000Z",
    deletedAt: null,
    id: `0199c2d0-0000-7000-8000-0000000000${suffix}`,
    name,
    organizationId: "org_1",
    status: "active",
    updatedAt: "2026-10-14T12:00:00.000Z",
  };
}

const shirts = category("Camisetas", "41");
const caps = category("Bonés", "42");
const socks = category("Meias", "43");

type User = ReturnType<typeof userEvent.setup>;

interface Answer {
  refuse: () => Promise<void>;
  succeed: () => Promise<void>;
}

/** Holds each command of `mock` until the test answers the one for that category. */
function hold(mock: typeof api.archive) {
  const held = new Map<string, Answer>();
  mock.mockImplementation(({ id }: { id: string }) => {
    const found = [shirts, caps, socks].find((each) => each.id === id);
    return new Promise((resolve, reject) => {
      held.set(id, {
        refuse: () =>
          act(() => {
            reject(new ORPCError("TOO_MANY_REQUESTS"));
            return Promise.resolve();
          }),
        succeed: () =>
          act(() => {
            resolve({ category: found, changed: true });
            return Promise.resolve();
          }),
      });
    });
  });
  return (of: CategoryReadModel) => {
    const answer = held.get(of.id);
    if (!answer) {
      throw new Error(`no command in flight for ${of.name}`);
    }
    return answer;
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

const button = (name: string) =>
  screen.getByRole<HTMLButtonElement>("button", { name });

const menuOf = (of: CategoryReadModel) => button(`Mais ações para ${of.name}`);

const confirmBoxOf = (of: CategoryReadModel) =>
  screen.queryByRole("group", { name: `Confirmar exclusão de ${of.name}` });

const skeleton = () => document.querySelector('[data-state="loading"]');

const noticeHasFocus = (sentence: string) =>
  waitFor(() =>
    expect(document.activeElement).toBe(
      screen.getByRole("group", { name: sentence })
    )
  );

/** The list is read again after a command that went through. */
const listed = () => screen.findByText(socks.name);

async function rowAction(user: User, of: CategoryReadModel, item: string) {
  await user.click(menuOf(of));
  await user.click(await screen.findByRole("menuitem", { name: item }));
}

async function deleteOf(user: User, of: CategoryReadModel) {
  await rowAction(user, of, "Excluir…");
  await user.click(button("Excluir categoria"));
}

// the whole screen in a DOM is slow on a loaded machine
configure({ asyncUtilTimeout: 10_000 });

beforeEach(() => {
  for (const mock of Object.values(api)) {
    mock.mockReset();
  }
  api.list.mockResolvedValue({ categories: [shirts, caps, socks] });
});

afterEach(cleanup);

describe("o fim de uma ação fecha só a própria confirmação", {
  timeout: 30_000,
}, () => {
  it("o sucesso da exclusão de uma deixa aberta a confirmação de outra", async () => {
    const answerOf = hold(api.delete);
    const user = await renderPage();
    await deleteOf(user, shirts);
    await rowAction(user, caps, "Excluir…");
    const box = confirmBoxOf(caps);

    await answerOf(shirts).succeed();

    await noticeHasFocus("Categoria “Camisetas” excluída.");
    // the same box, never taken down and put back
    expect(box).not.toBeNull();
    expect(confirmBoxOf(caps)).toBe(box);
  });

  it("o sucesso do arquivamento de uma deixa aberta a confirmação de outra", async () => {
    const answerOf = hold(api.archive);
    const user = await renderPage();
    await rowAction(user, shirts, "Arquivar");
    await rowAction(user, caps, "Excluir…");
    const box = confirmBoxOf(caps);

    await answerOf(shirts).succeed();

    await noticeHasFocus("Categoria “Camisetas” arquivada.");
    // the same box, never taken down and put back
    expect(box).not.toBeNull();
    expect(confirmBoxOf(caps)).toBe(box);
  });

  it("o sucesso da exclusão fecha a confirmação dela e relê com o esqueleto", async () => {
    const answerOf = hold(api.delete);
    const user = await renderPage();
    await deleteOf(user, shirts);
    let readAgain: () => void = () => undefined;
    api.list.mockReturnValueOnce(
      new Promise((resolve) => {
        readAgain = () => resolve({ categories: [shirts, caps, socks] });
      })
    );

    await answerOf(shirts).succeed();
    expect(skeleton()).not.toBeNull();
    await act(() => {
      readAgain();
      return Promise.resolve();
    });
    await listed();

    expect(confirmBoxOf(shirts)).toBeNull();
    expect(menuOf(shirts).disabled).toBe(false);
  });
});

describe("com duas categorias em envio", { timeout: 30_000 }, () => {
  async function archiveTwo() {
    const answerOf = hold(api.archive);
    const user = await renderPage();
    await rowAction(user, shirts, "Arquivar");
    await rowAction(user, caps, "Arquivar");
    return { answerOf, user };
  }

  const newButton = () => button("Nova categoria");
  const activeTab = () => screen.getByRole("tab", { name: "Ativas" });

  it.each([
    ["sucesso", "succeed"],
    ["recusa", "refuse"],
  ] as const)(
    "%s na segunda liga a segunda e não a primeira",
    async (_name, outcome) => {
      const { answerOf } = await archiveTwo();
      expect(menuOf(shirts).disabled).toBe(true);
      expect(menuOf(caps).disabled).toBe(true);

      await answerOf(caps)[outcome]();
      await listed();

      expect(menuOf(shirts).disabled).toBe(true);
      expect(menuOf(caps).disabled).toBe(false);
      expect(screen.getAllByText("Atualizando…")).toHaveLength(1);
    }
  );

  it.each([
    ["sucesso", "succeed"],
    ["recusa", "refuse"],
  ] as const)(
    "%s na primeira liga a primeira e não a segunda",
    async (_name, outcome) => {
      const { answerOf } = await archiveTwo();

      await answerOf(shirts)[outcome]();
      await listed();

      expect(menuOf(shirts).disabled).toBe(false);
      expect(menuOf(caps).disabled).toBe(true);
      expect(screen.getAllByText("Atualizando…")).toHaveLength(1);
    }
  );

  it("'Nova categoria' e as abas esperam a última terminar", async () => {
    const { answerOf } = await archiveTwo();

    await answerOf(shirts).succeed();
    await listed();
    expect(newButton().disabled).toBe(true);
    expect(activeTab().matches(":disabled, [data-disabled]")).toBe(true);

    await answerOf(caps).succeed();
    await listed();
    expect(newButton().disabled).toBe(false);
    expect(activeTab().matches(":disabled, [data-disabled]")).toBe(false);
    expect(screen.queryByText("Atualizando…")).toBeNull();
  });

  it("o fim de uma ação de linha não religa o salvar, e o renomear sai uma vez", async () => {
    api.rename.mockImplementation(() => new Promise(() => undefined));
    const { answerOf, user } = await archiveTwo();
    await answerOf(shirts).succeed();
    await listed();
    await rowAction(user, socks, "Renomear");
    const field = await screen.findByRole("textbox", {
      name: "Nome da categoria",
    });
    const save = screen.getByRole<HTMLButtonElement>("button", {
      name: "Salvar alterações",
    });

    // the other row is still in flight: the form waits and nothing goes out
    await user.type(field, " lisas");
    await user.click(save);
    expect(save.disabled).toBe(true);
    expect(api.rename).not.toHaveBeenCalled();

    await answerOf(caps).succeed();
    await user.type(field, " lisas");
    await user.click(save);
    await user.click(save);

    await waitFor(() => expect(save.disabled).toBe(true));
    expect(api.rename).toHaveBeenCalledTimes(1);
  });
});
