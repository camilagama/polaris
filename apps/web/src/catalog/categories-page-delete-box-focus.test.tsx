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
import { browserConnection } from "../lib/browser-connection";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { CategoriesPage } from "./categories-page";

const api = vi.hoisted(() => ({
  archive: vi.fn(),
  delete: vi.fn(),
  list: vi.fn(),
}));

vi.mock("../lib/orpc", () => ({ orpcClient: { category: api } }));
vi.mock("../lib/motion-level", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/motion-level")>()),
  useMotionLevel: () => "none" as const,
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

const ARCHIVED = "Categoria “Camisetas” arquivada.";

type User = ReturnType<typeof userEvent.setup>;

function hold(mock: typeof api.archive) {
  const held = new Map<
    string,
    { fail: () => Promise<void>; succeed: () => Promise<void> }
  >();
  mock.mockImplementation(({ id }: { id: string }) => {
    const found = [shirts, caps, socks].find((each) => each.id === id);
    return new Promise((resolve, reject) => {
      held.set(id, {
        fail: () =>
          act(() => {
            reject(new TypeError("Failed to fetch"));
            return Promise.resolve();
          }),
        succeed: () =>
          act(() => {
            resolve({
              category: { ...found, status: "archived" },
              changed: true,
            });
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

/** The box defers its focus by a macrotask: an assertion made before it runs proves nothing. */
const settle = () =>
  act(() => new Promise<void>((resolve) => window.setTimeout(resolve, 0)));

const listReturns = (...categories: CategoryReadModel[]) =>
  api.list.mockResolvedValue({ categories });

const listFails = () =>
  api.list.mockRejectedValueOnce(new ORPCError("BAD_REQUEST", { status: 400 }));

let connected = true;
const connectionListeners = new Set<() => void>();

function setConnected(next: boolean) {
  connected = next;
  return act(() => {
    for (const listener of connectionListeners) {
      listener();
    }
    return Promise.resolve();
  });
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

const boxOfCaps = () =>
  screen.queryByRole("group", { name: "Confirmar exclusão de Bonés" });

/** The region of the result, which also holds the error of another row when there is one. */
const noticeGroup = () => screen.getByText(ARCHIVED).closest('[role="group"]');

const listGone = () =>
  screen.findByRole("button", { name: "Tentar novamente" });

async function rowAction(user: User, of: CategoryReadModel, item: string) {
  await user.click(button(`Mais ações para ${of.name}`));
  await user.click(await screen.findByRole("menuitem", { name: item }));
}

async function askToDeleteCaps(user: User) {
  await rowAction(user, caps, "Excluir…");
  await waitFor(() => expect(document.activeElement).toBe(boxOfCaps()));
}

async function listGoneWhileArchiving() {
  const answerOf = hold(api.archive);
  const user = await renderPage();
  await rowAction(user, shirts, "Arquivar");
  await rowAction(user, socks, "Arquivar");
  await askToDeleteCaps(user);
  listFails();
  await answerOf(socks).fail();
  await listGone();
  expect(boxOfCaps()).toBeNull();
  return { answerOf, user };
}

async function listGoneAfterArchiving() {
  const answerOf = hold(api.archive);
  const user = await renderPage();
  await rowAction(user, shirts, "Arquivar");
  await askToDeleteCaps(user);
  listFails();
  await answerOf(shirts).succeed();
  await listGone();
  await settle();
  expect(boxOfCaps()).toBeNull();
  expect(document.activeElement).toBe(noticeGroup());
  return { user };
}

// the whole screen in a DOM is slow on a loaded machine
configure({ asyncUtilTimeout: 10_000 });

beforeEach(() => {
  for (const mock of Object.values(api)) {
    mock.mockReset();
  }
  listReturns(shirts, caps, socks);
  connected = true;
  connectionListeners.clear();
  vi.spyOn(browserConnection, "isOnline").mockImplementation(() => connected);
  vi.spyOn(browserConnection, "subscribe").mockImplementation((listener) => {
    connectionListeners.add(listener);
    return () => connectionListeners.delete(listener);
  });
  vi.spyOn(browserConnection, "probeNow").mockResolvedValue("offline");
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("a confirmação de excluir que a lista traz de volta", {
  timeout: 30_000,
}, () => {
  it("deixa o foco no aviso do resultado e continua aberta", async () => {
    const { answerOf } = await listGoneWhileArchiving();
    listReturns(caps, socks);

    await answerOf(shirts).succeed();
    await waitFor(() => expect(boxOfCaps()).not.toBeNull());
    await settle();

    expect(document.activeElement).toBe(noticeGroup());
    expect(api.delete).not.toHaveBeenCalled();
  });

  it("deixa o foco no título depois de 'Tentar novamente'", async () => {
    const { user } = await listGoneAfterArchiving();
    listReturns(caps, socks);

    await user.click(button("Tentar novamente"));
    await waitFor(() => expect(boxOfCaps()).not.toBeNull());
    await settle();

    expect(document.activeElement).toBe(
      screen.getByRole("heading", { name: "Categorias" })
    );
    expect(api.delete).not.toHaveBeenCalled();
  });

  it("deixa o foco no aviso quando a conexão volta", async () => {
    await listGoneAfterArchiving();
    listReturns(caps, socks);

    await setConnected(false);
    await setConnected(true);
    await waitFor(() => expect(boxOfCaps()).not.toBeNull());
    await settle();

    expect(document.activeElement).toBe(noticeGroup());
    expect(api.delete).not.toHaveBeenCalled();
  });

  it("com a exclusão dela em envio, deixa o foco no título depois de 'Tentar novamente'", async () => {
    const deletionOf = hold(api.delete);
    const answerOf = hold(api.archive);
    const user = await renderPage();
    await rowAction(user, shirts, "Arquivar");
    await askToDeleteCaps(user);
    await user.click(button("Excluir categoria"));
    listFails();
    await answerOf(shirts).succeed();
    await listGone();
    listReturns(caps, socks);

    await user.click(button("Tentar novamente"));
    await waitFor(() => expect(boxOfCaps()).not.toBeNull());
    await settle();

    expect(document.activeElement).toBe(
      screen.getByRole("heading", { name: "Categorias" })
    );
    expect(button("Manter categoria").disabled).toBe(true);

    // once that send is over, the next one from the same box takes the focus as usual
    await deletionOf(caps).fail();
    await waitFor(() =>
      expect(button("Manter categoria").disabled).toBe(false)
    );
    await user.click(button("Excluir categoria"));
    await waitFor(() => expect(document.activeElement).toBe(boxOfCaps()));
  });

  it("não volta se a categoria saiu da lista, e o foco fica no aviso", async () => {
    const { answerOf } = await listGoneWhileArchiving();
    listReturns(socks);

    await answerOf(shirts).succeed();
    await waitFor(() => expect(screen.queryByText(caps.name)).toBeNull());
    await settle();

    expect(boxOfCaps()).toBeNull();
    expect(document.activeElement).toBe(noticeGroup());
    expect(api.delete).not.toHaveBeenCalled();
  });

  it("'Excluir…' depois da volta leva o foco à caixa e 'Manter categoria' o devolve", async () => {
    const { answerOf, user } = await listGoneWhileArchiving();
    listReturns(caps, socks);
    await answerOf(shirts).succeed();
    await waitFor(() => expect(boxOfCaps()).not.toBeNull());
    await settle();

    await user.click(button("Manter categoria"));
    await waitFor(() =>
      expect(document.activeElement).toBe(button("Mais ações para Bonés"))
    );

    await askToDeleteCaps(user);
  });

  it("aberta pelo botão leva o foco à caixa, e 'Manter categoria' o devolve", async () => {
    const user = await renderPage();

    await askToDeleteCaps(user);
    await user.click(button("Manter categoria"));

    await waitFor(() =>
      expect(document.activeElement).toBe(button("Mais ações para Bonés"))
    );
  });
});
