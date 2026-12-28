// @vitest-environment happy-dom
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

type Action = "archive" | "delete" | "restore";
type Filter = "Ativas" | "Arquivadas";

const RESULT: Record<Action, Status> = {
  archive: "archived",
  delete: "deleted",
  restore: "active",
};
const DONE: Record<Action, string> = {
  archive: "arquivada",
  delete: "excluída",
  restore: "restaurada",
};
const ITEM: Record<Exclude<Action, "delete">, string> = {
  archive: "Arquivar",
  restore: "Restaurar",
};

function rowsOf(filter: Filter) {
  const status = filter === "Ativas" ? "active" : "archived";
  return {
    caps: category("Bonés", "42", status),
    shirts: category("Camisetas", "41", status),
    socks: category("Meias", "43", status),
  };
}

type User = ReturnType<typeof userEvent.setup>;

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return {
    promise,
    resolve: (value: T) =>
      act(() => {
        resolve(value);
        return Promise.resolve();
      }),
  };
}

interface Listed {
  categories: CategoryReadModel[];
}
interface Answered {
  category: CategoryReadModel;
  changed: boolean;
}

/** Holds the next read of the list until the test answers it. */
function holdNextRead() {
  const read = deferred<Listed>();
  api.list.mockReturnValueOnce(read.promise);
  return read;
}

/** Holds the next command of `action` until the test answers it. */
function holdNext(action: Action) {
  const answer = deferred<Answered>();
  api[action].mockReturnValueOnce(answer.promise);
  return (of: CategoryReadModel, status: Status = RESULT[action]) =>
    answer.resolve({ category: { ...of, status }, changed: true });
}

const button = (name: string) =>
  screen.getByRole<HTMLButtonElement>("button", { name });

const menuOf = (of: CategoryReadModel) => button(`Mais ações para ${of.name}`);

const rowOf = (of: CategoryReadModel) =>
  document.querySelector<HTMLElement>(`[data-category-id="${of.id}"]`);

const confirmBoxOf = (of: CategoryReadModel) =>
  screen.queryByRole("group", { name: `Confirmar exclusão de ${of.name}` });

const skeleton = () => document.querySelector('[data-state="loading"]');

const noticeOf = (action: Action, of: CategoryReadModel) =>
  screen.getByRole("group", {
    name: `Categoria “${of.name}” ${DONE[action]}.`,
  });

async function renderPage(filter: Filter) {
  const rows = rowsOf(filter);
  const all = [rows.shirts, rows.caps, rows.socks];
  api.list.mockResolvedValue({ categories: all });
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
  await screen.findByRole("button", { name: "Mais ações para Meias" });
  if (filter === "Arquivadas") {
    await user.click(screen.getByRole("tab", { name: filter }));
    await screen.findByRole("button", { name: "Mais ações para Meias" });
  }
  return { ...rows, all, user };
}

async function pick(user: User, of: CategoryReadModel, item: string) {
  await user.click(menuOf(of));
  await user.click(await screen.findByRole("menuitem", { name: item }));
}

/** Sends `action` on the row; the answer stays held. */
async function send(user: User, of: CategoryReadModel, action: Action) {
  if (action === "delete") {
    await pick(user, of, "Excluir…");
    await user.click(button("Excluir categoria"));
  } else {
    await pick(user, of, ITEM[action]);
  }
}

// the whole screen in a DOM is slow on a loaded machine
configure({ asyncUtilTimeout: 10_000 });

beforeEach(() => {
  for (const mock of Object.values(api)) {
    mock.mockReset();
  }
});

afterEach(cleanup);

describe("com a confirmação de outra linha aberta, a linha já mostra a resposta", {
  timeout: 30_000,
}, () => {
  it.each([
    ["archive", "Ativas"],
    ["restore", "Arquivadas"],
    ["delete", "Ativas"],
    ["delete", "Arquivadas"],
  ] as const)(
    "%s em %s: a linha sai antes da releitura, e o foco fica no aviso",
    async (action, filter) => {
      const { all, caps, shirts, socks, user } = await renderPage(filter);
      const answer = holdNext(action);
      await send(user, shirts, action);
      await pick(user, caps, "Excluir…");
      const box = confirmBoxOf(caps);
      const read = holdNextRead();

      await answer(shirts);

      expect(rowOf(shirts)).toBeNull();
      expect(rowOf(socks)).not.toBeNull();
      expect(skeleton()).toBeNull();
      expect(box).not.toBeNull();
      expect(confirmBoxOf(caps)).toBe(box);
      await waitFor(() =>
        expect(document.activeElement).toBe(noticeOf(action, shirts))
      );

      await read.resolve({
        categories: all.filter((each) => each.id !== shirts.id),
      });

      expect(rowOf(shirts)).toBeNull();
      expect(confirmBoxOf(caps)).toBe(box);
      expect(document.activeElement).toBe(noticeOf(action, shirts));
    }
  );

  it("a linha que o filtro ainda inclui mostra o que veio na resposta", async () => {
    const { caps, shirts, user } = await renderPage("Ativas");
    const answer = holdNext("archive");
    await send(user, shirts, "archive");
    await pick(user, caps, "Excluir…");
    holdNextRead();

    await answer({ ...shirts, name: "Camisetas lisas" }, "active");

    expect(rowOf(shirts)?.textContent).toContain("Camisetas lisas");
  });

  it("a releitura manda sobre a linha", async () => {
    const { all, caps, shirts, user } = await renderPage("Ativas");
    const answer = holdNext("archive");
    await send(user, shirts, "archive");
    await pick(user, caps, "Excluir…");
    const read = holdNextRead();
    await answer(shirts);
    expect(rowOf(shirts)).toBeNull();

    // restored elsewhere in the meantime
    await read.resolve({ categories: all });

    expect(menuOf(shirts).disabled).toBe(false);
    expect(rowOf(shirts)?.textContent).toContain("Ativa");
  });

  it("a leitura pedida antes da ação, chegando logo atrás da resposta, não traz a linha de volta", async () => {
    const { all, caps, shirts, socks, user } = await renderPage("Ativas");
    const answerSocks = holdNext("archive");
    const answerShirts = holdNext("archive");
    await send(user, socks, "archive");
    await send(user, shirts, "archive");
    await pick(user, caps, "Excluir…");
    const older = holdNextRead();
    await answerSocks(socks);
    holdNextRead();

    // one outer act: the old read lands before React runs any effect of the answer
    await act(async () => {
      await answerShirts(shirts);
      await older.resolve({
        categories: all.filter((each) => each.id !== socks.id),
      });
    });

    expect(rowOf(shirts)).toBeNull();
    expect(rowOf(socks)).toBeNull();
  });
});

describe("sem confirmação aberta em outra linha", { timeout: 30_000 }, () => {
  it("a releitura segue com o esqueleto", async () => {
    const { shirts, user } = await renderPage("Ativas");
    const answer = holdNext("archive");
    await send(user, shirts, "archive");
    holdNextRead();

    await answer(shirts);

    expect(skeleton()).not.toBeNull();
  });
});
