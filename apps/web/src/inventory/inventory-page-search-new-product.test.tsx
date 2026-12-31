// @vitest-environment happy-dom
import type { InventoryBalanceEntryReadModel } from "@polaris/contracts";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { InventoryPage } from "./inventory-page";
import {
  defaultStockFilters,
  initialStockListState,
  type StockFilters,
  stockListView,
  stockLoaded,
  stockLoadFailed,
  stockLoading,
} from "./stock-list-model";

/** The page with its own hooks and panel: only the server, the device and the connection are stood in for. */
const world = vi.hoisted(() => ({
  entries: [] as InventoryBalanceEntryReadModel[],
  failing: false,
  held: false,
  workspace: null as unknown,
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    inventory: {
      listBalances: (input: { query?: string; stock: string }) => {
        if (world.held) {
          return new Promise(() => undefined);
        }
        if (world.failing) {
          return Promise.reject(new Error("no answer"));
        }
        return Promise.resolve({
          entries: world.entries.filter(
            (entry) =>
              (input.stock !== "without_stock" || entry.quantity === 0) &&
              entry.productName
                .toLowerCase()
                .includes((input.query ?? "").toLowerCase())
          ),
          nextCursor: null,
        });
      },
    },
    stockSettings: {
      get: () => Promise.resolve({ lowStockThreshold: null }),
    },
  },
}));
vi.mock("../offline/runtime/use-local-workspace", () => ({
  useLocalWorkspace: () => world.workspace,
}));
vi.mock("../offline/local-stock-entries", () => ({
  filterLocalStockEntries: (
    copy: InventoryBalanceEntryReadModel[],
    filters: { query: string }
  ) => ({
    entries: copy.filter((entry) =>
      entry.productName.toLowerCase().includes(filters.query.toLowerCase())
    ),
    more: false,
  }),
  localStockEntries: (copy: InventoryBalanceEntryReadModel[]) => copy,
  readLocalCatalog: () => Promise.resolve(world.entries),
}));

const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};

const SHIRT: InventoryBalanceEntryReadModel = {
  isDefaultVariant: true,
  listPrice: null,
  movingAverageCost: "10.000000",
  productId: "11111111-1111-4111-8111-111111111111",
  productName: "Camiseta",
  productStatus: "active",
  quantity: 5,
  sku: null,
  updatedAt: "2026-10-09T12:00:00.000Z",
  values: [],
  variantId: "0199c2d0-0000-7000-8000-00000000b001",
  version: 3,
};

const NEW_PRODUCT = "Cadastrar produto";
const HREF = "/products?novo=1";
const SEARCH = "Buscar no estoque";
const NOTHING_FOUND = "Nenhum item com “xicara”.";
/** The search is read 300 ms after the typing pauses, and a busy machine draws the whole screen slowly. */
const SLOW = { timeout: 5000 };
vi.setConfig({ testTimeout: 20_000 });

// by text and not by role: a query by role over the whole screen takes seconds on a busy machine
const newProduct = () => screen.queryByText(NEW_PRODUCT)?.closest("a") ?? null;
const findNewProduct = () =>
  waitFor(() => {
    const link = newProduct();
    if (!link) {
      throw new Error("no link to a new product");
    }
    return link;
  });
const clearFilters = () => screen.queryByText("Limpar filtros");
const searchField = () => screen.getByLabelText<HTMLInputElement>(SEARCH);
const search = (query: string) =>
  fireEvent.change(searchField(), { target: { value: query } });

/** What a press on a link would have asked for: happy-dom would try to load the page. */
let followed: (string | null)[] = [];

function followLink(event: Event) {
  const link = (event.target as Element).closest("a");
  if (link) {
    event.preventDefault();
    followed.push(link.getAttribute("href"));
  }
}

beforeEach(() => {
  vi.useFakeTimers({
    now: new Date("2026-11-04T01:30:00.000Z"),
    toFake: ["Date"],
  });
  world.entries = [SHIRT];
  world.failing = false;
  world.held = false;
  world.workspace = null;
  followed = [];
  document.addEventListener("click", followLink);
  window.history.replaceState(null, "", "/inventory");
});

afterEach(() => {
  document.removeEventListener("click", followLink);
  cleanup();
  vi.useRealTimers();
  sessionStorage.clear();
  localStorage.clear();
  window.history.replaceState(null, "", "/");
});

function mount(address = "/inventory") {
  window.history.replaceState(null, "", address);
  return render(
    <StaticOrganizationProvider organization={ORGANIZATION}>
      <main id="conteudo" tabIndex={-1}>
        <InventoryPage />
      </main>
    </StaticOrganizationProvider>
  );
}

/** A row stays above a search that finds nothing once its typed work is undone with the panel open. */
async function searchNothingWithPanelOpen() {
  mount();
  await screen.findByText("Camiseta");
  fireEvent.click(screen.getByLabelText("Receber estoque de Camiseta"));
  fireEvent.change(screen.getByLabelText("Quantidade recebida"), {
    target: { value: "2" },
  });
  search("xicara");
  await screen.findByText(NOTHING_FOUND, undefined, SLOW);
  fireEvent.change(screen.getByLabelText("Quantidade recebida"), {
    target: { value: "1" },
  });
  expect(screen.getByLabelText("Quantidade recebida")).toBeTruthy();
}

async function searchNothing() {
  mount();
  await screen.findByText("Camiseta");
  search("xicara");
  await screen.findByText(NOTHING_FOUND, undefined, SLOW);
}

/** Tabs through the page as the keyboard does, giving up well past the number of controls of the screen. */
async function tabUntil(
  user: ReturnType<typeof userEvent.setup>,
  target: Element,
  left = 40
): Promise<void> {
  if (left === 0 || document.activeElement === target) {
    return;
  }
  await user.tab();
  await tabUntil(user, target, left - 1);
}

describe.each([
  ["lista vazia", searchNothing],
  ["lista vazia com o painel de uma linha aberto", searchNothingWithPanelOpen],
] as const)("Estoque, busca sem resultado: %s", (_name, arrive) => {
  it("o botão vem depois da frase e o toque o segue, sem o texto no endereço", async () => {
    await arrive();
    const link = await findNewProduct();
    expect(screen.getByText(NOTHING_FOUND).nextElementSibling).toBe(link);
    await userEvent.setup().pointer({ keys: "[TouchA]", target: link });
    expect(followed).toEqual([HREF]);
    expect(window.location.href).not.toContain("xicara");
    expect(clearFilters()).toBeNull();
  });

  it("pelo teclado, Tab do campo de busca chega ao botão e Enter o segue", async () => {
    await arrive();
    const link = await findNewProduct();
    const user = userEvent.setup();
    searchField().focus();
    await tabUntil(user, link);
    expect(document.activeElement).toBe(link);
    await user.keyboard("{Enter}");
    expect(followed).toEqual([HREF]);
  });
});

describe("Estoque: o botão que sai com o foco nele", () => {
  it.each([
    ["na lista vazia", searchNothing],
    ["com o painel de uma linha aberto", searchNothingWithPanelOpen],
  ])("%s, a releitura leva o foco ao título", async (_name, arrive) => {
    await arrive();
    const link = await findNewProduct();
    link.focus();
    world.held = true;
    fireEvent.click(screen.getByText("Atualizar"));
    await waitFor(() => expect(newProduct()).toBeNull());
    await waitFor(() =>
      expect(document.activeElement?.textContent).toBe("Estoque")
    );
    expect(document.activeElement?.tagName).toBe("H1");
  });
});

describe("Estoque: quando o botão não aparece", () => {
  it("com resultado", async () => {
    mount("/inventory?busca=Cami");
    await screen.findByText("Camiseta");
    expect(newProduct()).toBeNull();
  });

  it("lendo pela primeira vez", () => {
    world.held = true;
    mount("/inventory?busca=xicara");
    expect(newProduct()).toBeNull();
  });

  it("lendo de novo depois de uma busca sem resultado", async () => {
    await searchNothing();
    await findNewProduct();
    world.held = true;
    search("xicaras");
    await waitFor(() => expect(newProduct()).toBeNull());
    expect(screen.getByText(NOTHING_FOUND)).toBeTruthy();
  });

  it("com erro na primeira leitura", async () => {
    world.failing = true;
    mount("/inventory?busca=xicara");
    await screen.findByText("Tentar novamente");
    expect(newProduct()).toBeNull();
  });

  it("com erro na releitura da mesma busca", async () => {
    await searchNothing();
    await findNewProduct();
    world.failing = true;
    fireEvent.click(screen.getByText("Atualizar"));
    await screen.findByText("Tentar novamente");
    expect(newProduct()).toBeNull();
  });

  it("sem texto na busca, na loja sem nenhum item", async () => {
    world.entries = [];
    mount();
    await screen.findByText("Ir para Produtos");
    expect(newProduct()).toBeNull();
  });

  it.each([
    ["filtro de saldo", "/inventory?busca=xicara&filtro=sem-saldo"],
    ["filtro de custo", "/inventory?busca=xicara&filtro=sem-custo"],
  ])("com %s, fica só o Limpar filtros", async (_filter, address) => {
    mount(address);
    await screen.findByText(
      "Nenhum item encontrado para “xicara” com estes filtros."
    );
    expect(clearFilters()).not.toBeNull();
    expect(newProduct()).toBeNull();
  });
});

describe("Estoque sem conexão", () => {
  it("com a cópia do aparelho lida, a busca sem resultado também oferece o cadastro", async () => {
    world.workspace = {
      dataVersion: 1,
      online: false,
      runtime: {},
      stores: { outbox: {}, writer: {} },
    };
    await searchNothing();
    expect((await findNewProduct()).getAttribute("href")).toBe(HREF);
  });
});

describe("quem decide o botão é o modelo da lista", () => {
  const searched: StockFilters = { ...defaultStockFilters, query: "xicara" };
  const read = stockLoaded(
    initialStockListState(),
    { entries: [], nextCursor: null },
    "k",
    searched
  );
  const offered = (filters: StockFilters, state = read) => {
    const view = stockListView(
      { ...state, readFilters: filters },
      defaultStockFilters
    );
    return view.kind === "empty" ? view.newProductHref : undefined;
  };

  it("oferece com texto e sem filtro que estreite, mesmo com os arquivados incluídos", () => {
    expect(offered(searched)).toBe(HREF);
    expect(offered({ ...searched, includeArchived: true })).toBe(HREF);
  });

  it("não oferece sem texto, só com espaços ou com filtro de saldo ou custo", () => {
    expect(offered(defaultStockFilters)).toBeUndefined();
    expect(offered({ ...searched, query: "  " })).toBeUndefined();
    for (const stock of ["with_stock", "low", "without_stock"] as const) {
      expect(offered({ ...searched, stock })).toBeUndefined();
    }
    expect(offered({ ...searched, unknownCost: true })).toBeUndefined();
  });

  it("não oferece enquanto relê nem depois de a releitura falhar", () => {
    expect(offered(searched, stockLoading(read))).toBeUndefined();
    expect(
      offered(searched, stockLoadFailed(read, new Error("x"), "k"))
    ).toBeUndefined();
  });
});
