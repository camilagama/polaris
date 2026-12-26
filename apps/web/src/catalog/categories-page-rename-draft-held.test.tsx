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
import { ConnectionRequiredSlot } from "../app-shell/connection-required-notice";
import type { LazyScreen } from "../app-shell/lazy-screen";
import { ScreenTabs, type TabPanel } from "../app-shell/screen-tabs";
import { browserConnection } from "../lib/browser-connection";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { CategoriesPage } from "./categories-page";

const api = vi.hoisted(() => ({
  archive: vi.fn(),
  delete: vi.fn(),
  list: vi.fn(),
  restore: vi.fn(),
}));

vi.mock("../lib/orpc", () => ({ orpcClient: { category: api } }));
vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: () => Promise<unknown>) => read(),
}));
vi.mock("../lib/motion-level", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/motion-level")>()),
  useMotionLevel: () => "none" as const,
}));

const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};

function category(name: string, suffix: string): CategoryReadModel {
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

const bags = category("Bolsas", "41");
const belts = category("Cintos", "42");

type User = ReturnType<typeof userEvent.setup>;

/** The connection of the tab, which the screen's own hook sees drop. */
let up = true;
const listeners = new Set<() => void>();

function drop() {
  return act(async () => {
    up = false;
    for (const listener of listeners) {
      listener();
    }
    await Promise.resolve();
  });
}

/** What the server has: archiving and restoring move a category between the two lists. */
let archived = new Set<string>();
let deleted = new Set<string>();

function listed(status: string) {
  return [bags, belts]
    .filter(({ id }) => !deleted.has(id))
    .filter(({ id }) => archived.has(id) === (status === "archived"))
    .map((one) => ({ ...one, status }));
}

// the whole screen in a DOM is slow on a loaded machine
configure({ asyncUtilTimeout: 10_000 });

beforeEach(() => {
  up = true;
  listeners.clear();
  archived = new Set();
  deleted = new Set();
  vi.spyOn(browserConnection, "isOnline").mockImplementation(() => up);
  vi.spyOn(browserConnection, "subscribe").mockImplementation((listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  });
  for (const mock of Object.values(api)) {
    mock.mockReset();
  }
  api.list.mockImplementation(({ status }: { status: string }) =>
    up
      ? Promise.resolve({ categories: listed(status) })
      : Promise.reject(new TypeError("Failed to fetch"))
  );
  api.archive.mockImplementation(({ id }: { id: string }) => {
    archived.add(id);
    return Promise.resolve({ category: bags, changed: true });
  });
  api.restore.mockImplementation(({ id }: { id: string }) => {
    archived.delete(id);
    return Promise.resolve({ category: bags, changed: true });
  });
  api.delete.mockImplementation(({ id }: { id: string }) => {
    deleted.add(id);
    return Promise.resolve({ category: belts, changed: true });
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function screenOf(Screen: () => React.ReactNode): LazyScreen {
  return Object.assign(Screen, { reset: () => undefined });
}

const PANELS: readonly TabPanel[] = [
  { Screen: screenOf(() => <p>Lista de produtos</p>), value: "produtos" },
  { Screen: screenOf(CategoriesPage), value: "categorias" },
];

const row = (name: string) =>
  screen.findByRole("button", { name: `Mais ações para ${name}` });

async function renderTab() {
  window.history.replaceState(null, "", "/products?aba=categorias");
  render(
    <StaticOrganizationProvider organization={ORGANIZATION}>
      <ConnectionRequiredSlot form={false} />
      <ScreenTabs
        label="Produtos e categorias"
        panels={PANELS}
        screen="products"
        title="Produtos"
      />
    </StaticOrganizationProvider>
  );
  await row("Bolsas");
  return userEvent.setup();
}

async function rowAction(user: User, name: string, item: string) {
  await user.click(await row(name));
  await user.click(await screen.findByRole("menuitem", { name: item }));
}

const field = () =>
  screen.getByRole<HTMLInputElement>("textbox", { name: "Nome da categoria" });

async function leaveRenameDraft(user: User) {
  await rowAction(user, "Bolsas", "Renomear");
  await user.type(field(), " de couro");
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
}

async function expectDraftAfterTheOtherTab(user: User) {
  await user.click(screen.getByRole("tab", { name: "Produtos" }));
  await screen.findByText("Lista de produtos");
  await user.click(screen.getByRole("tab", { name: "Categorias" }));
  await rowAction(user, "Bolsas", "Renomear");
  expect(field().value).toBe("Bolsas de couro");
}

describe("o nome digitado em 'Renomear' e não salvo", {
  timeout: 30_000,
}, () => {
  it("continua depois de excluir outra categoria e passar pela aba Produtos", async () => {
    const user = await renderTab();
    await leaveRenameDraft(user);

    await rowAction(user, "Cintos", "Excluir…");
    await user.click(screen.getByRole("button", { name: "Excluir categoria" }));
    await screen.findByText("Categoria “Cintos” excluída.");

    await expectDraftAfterTheOtherTab(user);
  });

  it("continua depois de arquivar a própria categoria, passar pela aba Produtos e restaurar", async () => {
    const user = await renderTab();
    await leaveRenameDraft(user);
    await rowAction(user, "Bolsas", "Arquivar");
    await screen.findByText("Categoria “Bolsas” arquivada.");

    await user.click(screen.getByRole("tab", { name: "Produtos" }));
    await screen.findByText("Lista de produtos");
    await user.click(screen.getByRole("tab", { name: "Categorias" }));
    await user.click(screen.getByRole("tab", { name: "Arquivadas" }));
    await rowAction(user, "Bolsas", "Restaurar");
    await screen.findByText("Categoria “Bolsas” restaurada.");
    await user.click(screen.getByRole("tab", { name: "Ativas" }));

    await rowAction(user, "Bolsas", "Renomear");

    expect(field().value).toBe("Bolsas de couro");
  });

  it("sem conexão e sem lista para mostrar, a faixa diz que o digitado fica", async () => {
    const user = await renderTab();
    await leaveRenameDraft(user);
    await drop();

    await user.click(screen.getByRole("tab", { name: "Arquivadas" }));
    await screen.findByRole("button", { name: "Tentar novamente" });

    expect(
      screen.getByText(
        "Esta tela precisa de conexão. O que você digitou fica aqui enquanto esta página estiver aberta."
      )
    ).toBeTruthy();
  });
});
