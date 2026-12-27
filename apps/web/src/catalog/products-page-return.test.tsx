// @vitest-environment happy-dom
import type { ProductReadModel } from "@polaris/contracts";
import {
  cleanup,
  configure,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  local: { current: null as unknown },
  pending: vi.fn(),
  products: vi.fn(),
  remove: vi.fn(),
  session: vi.fn(),
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    billing: { readPlan: () => Promise.reject(new Error("no plan")) },
    category: { list: () => Promise.resolve({ categories: [] }) },
    product: {
      delete: api.remove,
      getVariants: () => Promise.resolve({ variants: [] }),
      list: api.products,
    },
  },
}));
vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  browserSessionLookup: {
    forget: () => undefined,
    lastUserId: () => "user-a",
    read: api.session,
  },
  useConnectionOnline: () => true,
}));
vi.mock("../lib/motion-level", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/motion-level")>()),
  useMotionLevel: () => "none" as const,
}));
vi.mock("../offline/runtime/use-local-workspace", () => ({
  useLocalWorkspace: () => api.local.current,
}));
vi.mock("../offline/product-create", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../offline/product-create")>()),
  pendingProducts: api.pending,
}));

import { navigateInApp, useAddress } from "../app-shell/address";
import { TabPanelScope } from "../app-shell/screen-title";
import { PHONE_QUERY } from "../lib/breakpoints";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { toLocalProductRow } from "./local-products";
import { ProductsPage } from "./products-page";

const organizationId = "0199c2d0-0000-7000-8000-00000000a001";
const SEARCH = "Casa";
const SEARCH_LABEL = "Buscar produto";
const NAME_FIELD = /Nome do produto/;
const SCROLLED = 480;
const ROW_MENU = /^Mais ações para/;

const product = (
  n: number,
  name: string,
  status: "active" | "archived"
): ProductReadModel => ({
  archivedAt: status === "archived" ? "2026-10-14T12:00:00.000Z" : null,
  categoryId: null,
  createdAt: "2026-10-14T12:00:00.000Z",
  deletedAt: null,
  description: null,
  id: `0199c2d0-0000-7000-8000-00000000002${n}`,
  name,
  organizationId,
  status,
  updatedAt: "2026-10-14T12:00:00.000Z",
  version: 1,
});
const jacket = product(1, "Casaco", "active");
const coat = product(2, "Casaco antigo", "archived");

const listOf = (status: string | undefined) =>
  status === "archived" ? [coat] : [jacket];

function Routes() {
  const { pathname } = useAddress();
  return pathname === "/products" ? (
    <TabPanelScope>
      <ProductsPage />
    </TabPanelScope>
  ) : (
    <p>Outra tela</p>
  );
}

function app() {
  render(
    <StaticOrganizationProvider
      organization={{
        id: organizationId,
        name: "Loja do teste",
        role: "owner",
        timezone: "America/Sao_Paulo",
      }}
    >
      <Routes />
    </StaticOrganizationProvider>
  );
  return userEvent.setup();
}

type User = ReturnType<typeof userEvent.setup>;
type Segment = "Ativos" | "Arquivados";

const search = () =>
  screen.getByRole("searchbox", { name: SEARCH_LABEL }) as HTMLInputElement;
const pressed = (name: Segment) =>
  screen.getByRole("tab", { name }).getAttribute("aria-selected");
const listedStatus = () => api.products.mock.calls.at(-1)?.[0].status;
const nameField = () =>
  screen.getByRole("textbox", { name: NAME_FIELD }) as HTMLInputElement;

async function chooseAndScroll(user: User, segment: Segment) {
  await user.click(await screen.findByRole("tab", { name: segment }));
  await screen.findByRole("button", { name: ROW_MENU });
  await user.type(search(), SEARCH);
  window.scrollTo(0, SCROLLED);
}

async function openProduct(user: User, name: string) {
  await user.click(
    document.querySelector<HTMLElement>("[data-row-open]") as HTMLElement
  );
  await screen.findByRole("dialog");
  await waitFor(() => expect(nameField().value).toBe(name));
}

async function seeStock(user: User) {
  await user.click(screen.getByRole("link", { name: "Ver estoque" }));
  await screen.findByText("Outra tela");
}

async function seeStockFromRefusal(user: User) {
  api.remove.mockRejectedValue(
    Object.assign(new Error("CONFLICT"), {
      code: "CONFLICT",
      data: { reason: "product_stock_not_empty" },
    })
  );
  await user.click(
    screen.getByRole("button", { name: "Mais ações para Casaco antigo" })
  );
  await user.click(await screen.findByRole("menuitem", { name: "Excluir…" }));
  await user.type(
    await screen.findByLabelText("Digite o nome do produto para confirmar"),
    "Casaco antigo"
  );
  await user.click(screen.getByRole("button", { name: "Excluir produto" }));
  await seeStock(user);
}

async function goBack() {
  window.history.back();
  await screen.findByRole("heading", { name: "Produtos" });
}

async function expectRestored(segment: Segment) {
  await waitFor(() => expect(search().value).toBe(SEARCH));
  expect(pressed(segment)).toBe("true");
  expect(listedStatus()).toBe(segment === "Ativos" ? "active" : "archived");
  await waitFor(() => expect(window.scrollY).toBe(SCROLLED));
}

async function expectClean() {
  await waitFor(() => expect(search().value).toBe(""));
  expect(pressed("Ativos")).toBe("true");
  expect(listedStatus()).toBe("active");
  expect(window.scrollY).toBe(0);
}

const storedText = () => JSON.stringify({ ...window.sessionStorage });

function stubPhone() {
  const noop = () => undefined;
  vi.stubGlobal("matchMedia", (query: string) => ({
    addEventListener: noop,
    addListener: noop,
    matches: query === PHONE_QUERY,
    media: query,
    removeEventListener: noop,
    removeListener: noop,
  }));
}

// the whole screen in a DOM is slow on a loaded machine
vi.setConfig({ testTimeout: 30_000 });
configure({ asyncUtilTimeout: 10_000 });

beforeEach(() => {
  window.sessionStorage.clear();
  window.history.pushState(null, "", "/products");
  window.scrollTo(0, 0);
  api.local.current = null;
  api.pending.mockReset().mockResolvedValue([]);
  api.remove.mockReset();
  api.products
    .mockReset()
    .mockImplementation((input: { status?: string }) =>
      Promise.resolve({ products: listOf(input.status) })
    );
  api.session.mockReset().mockResolvedValue({
    body: { user: { email: "a@b.c", id: "user-a" } },
    status: 200,
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Produtos: voltar traz a lista como estava", () => {
  it.each(["Ativos", "Arquivados"] as const)(
    '%s: "Ver estoque" do diálogo e voltar mostra a mesma busca, o mesmo segmentado e a mesma posição',
    async (segment) => {
      const user = app();
      await chooseAndScroll(user, segment);
      await openProduct(
        user,
        segment === "Ativos" ? "Casaco" : "Casaco antigo"
      );
      await seeStock(user);

      await goBack();

      await expectRestored(segment);
      expect(screen.queryByRole("dialog")).toBeNull();
    }
  );

  it("no celular, o que se guarda é da entrada da lista, não da entrada do diálogo", async () => {
    stubPhone();
    const user = app();
    await chooseAndScroll(user, "Arquivados");
    await openProduct(user, "Casaco antigo");
    await waitFor(() =>
      expect(window.history.state).toHaveProperty("polarisDialog")
    );
    await seeStock(user);

    await goBack();

    await expectRestored("Arquivados");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(window.history.state).not.toHaveProperty("polarisDialog");
  });

  it('"Ver estoque" da exclusão recusada também guarda', async () => {
    const user = app();
    await chooseAndScroll(user, "Arquivados");
    await seeStockFromRefusal(user);

    await goBack();

    await expectRestored("Arquivados");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it('"Resolver em Pendências" de uma linha guarda', async () => {
    api.local.current = {
      dataVersion: 1,
      online: true,
      runtime: {
        localDataChanged: () => undefined,
        refreshCounts: () => Promise.resolve(),
        syncNow: () => Promise.resolve(),
      },
      stores: {
        outbox: { snapshot: () => Promise.resolve({ commands: [] }) },
        writer: {
          rows: (collection: string) =>
            Promise.resolve(
              collection === "products" ? [toLocalProductRow(jacket)] : []
            ),
        },
      },
    };
    api.pending.mockResolvedValue([
      { code: "CONFLICT", productId: jacket.id, state: "rejected" },
    ]);
    const user = app();
    await screen.findByRole("link", { name: "Resolver em Pendências" });
    await user.type(search(), SEARCH);
    window.scrollTo(0, SCROLLED);

    // the click is let through React and then stopped: the environment would try to load the other page
    const stop = (event: Event) => event.preventDefault();
    window.addEventListener("click", stop);
    fireEvent.click(
      screen.getByRole("link", { name: "Resolver em Pendências" })
    );
    window.removeEventListener("click", stop);
    // the full load of Pendências and the step back: the same entry, with a new tree
    cleanup();
    window.scrollTo(0, 0);
    app();

    await waitFor(() => expect(search().value).toBe(SEARCH));
    await waitFor(() => expect(window.scrollY).toBe(SCROLLED));
  });

  it("o rascunho do diálogo continua guardado, e o texto da busca não vai para o endereço", async () => {
    const user = app();
    await chooseAndScroll(user, "Ativos");
    await openProduct(user, "Casaco");
    await user.type(nameField(), " de couro");
    await seeStock(user);

    await goBack();
    await expectRestored("Ativos");
    expect(window.location.search + window.location.hash).toBe("");
    expect(JSON.stringify(window.history.state)).not.toContain(SEARCH);
    expect(storedText()).not.toContain(SEARCH);

    await openProduct(user, "Casaco de couro");
  });

  it("abrir Produtos pelo menu (entrada nova) abre como hoje", async () => {
    const user = app();
    await chooseAndScroll(user, "Arquivados");
    await openProduct(user, "Casaco antigo");
    await seeStock(user);

    navigateInApp("/products");
    await screen.findByRole("heading", { name: "Produtos" });

    await expectClean();
  });

  it("sem sair pela lista, montar de novo abre como hoje", async () => {
    const user = app();
    await chooseAndScroll(user, "Arquivados");
    cleanup();
    window.scrollTo(0, 0);
    app();

    await expectClean();
  });

  it("na entrada aberta por ?arquivados=1, o segmentado escolhido depois vence o do link", async () => {
    window.history.replaceState(null, "", "/products?arquivados=1");
    const user = app();
    await waitFor(() => expect(pressed("Arquivados")).toBe("true"));
    await chooseAndScroll(user, "Ativos");
    await openProduct(user, "Casaco");
    await seeStock(user);

    await goBack();

    await expectRestored("Ativos");
  });

  it("na entrada aberta por ?produto=, o link de um produto da outra lista não troca o segmentado escolhido", async () => {
    window.history.replaceState(null, "", `/products?produto=${jacket.id}`);
    const user = app();
    await screen.findByRole("dialog");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await chooseAndScroll(user, "Arquivados");
    await seeStockFromRefusal(user);
    const reads = api.products.mock.calls.length;

    await goBack();
    // the list and the product of the address are both read again
    await waitFor(() =>
      expect(api.products.mock.calls.length).toBeGreaterThan(reads + 1)
    );
    await screen.findByRole("button", { name: ROW_MENU });

    expect(search().value).toBe(SEARCH);
    expect(pressed("Arquivados")).toBe("true");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("na entrada aberta por ?produto=, sair pelo diálogo e voltar reabre o produto como hoje", async () => {
    window.history.replaceState(null, "", `/products?produto=${jacket.id}`);
    const user = app();
    await screen.findByRole("dialog");
    await seeStock(user);

    window.history.back();

    await screen.findByRole("dialog");
    expect(screen.getByRole("tab", { name: "Variantes" })).toBeDefined();
  });
});
