// @vitest-environment happy-dom
import type { InventoryBalanceEntryReadModel } from "@polaris/contracts";
import {
  act,
  cleanup,
  configure,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { InventoryPage } from "./inventory-page";

interface ListInput {
  cost?: string;
  query?: string;
  variantIds?: string[];
}

const world = vi.hoisted(() => ({
  entries: [] as InventoryBalanceEntryReadModel[],
  /** Which server reads wait for the test to release them. */
  holds: (_input: { query?: string; variantIds?: string[] }): boolean => false,
  receiveStock: vi.fn(),
  releases: [] as (() => void)[],
  workspace: null as unknown,
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    inventory: {
      listBalances: (input: ListInput) => {
        const page = {
          entries: world.entries.filter(
            (entry) =>
              (input.variantIds?.includes(entry.variantId) ?? true) &&
              (input.cost !== "unknown" || entry.movingAverageCost === null) &&
              entry.productName
                .toLowerCase()
                .includes((input.query ?? "").toLowerCase())
          ),
          nextCursor: null,
        };
        if (!world.holds(input)) {
          return Promise.resolve(page);
        }
        return new Promise((answer) => {
          world.releases.push(() => answer(page));
        });
      },
      receiveStock: world.receiveStock,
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
    filters: { query?: string; variantIds?: string[] }
  ) => ({
    entries: copy.filter(
      (entry) =>
        (filters.variantIds?.includes(entry.variantId) ?? true) &&
        entry.productName
          .toLowerCase()
          .includes((filters.query ?? "").toLowerCase())
    ),
    more: false,
  }),
  localStockEntries: (copy: InventoryBalanceEntryReadModel[]) => copy,
  readLocalCatalog: () =>
    Promise.resolve(
      world.entries.map((entry) => ({ ...entry, movingAverageCost: null }))
    ),
}));
// a pill taken out stays on the page while its exit runs, which never ends here
vi.mock("@/lib/motion-level", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/motion-level")>()),
  useMotionLevel: () => "none" as const,
}));

// a busy machine takes longer than the defaults to draw the whole page
configure({ asyncUtilTimeout: 10_000 });
vi.setConfig({ testTimeout: 30_000 });

const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};
const SHIRT = "0199c2d0-0000-7000-8000-00000000b001";
const MUG = "0199c2d0-0000-7000-8000-00000000b002";
const CAP = "0199c2d0-0000-7000-8000-00000000b003";

const stockEntry = (
  variantId: string,
  productName: string,
  more: Partial<InventoryBalanceEntryReadModel> = {}
): InventoryBalanceEntryReadModel => ({
  isDefaultVariant: true,
  listPrice: null,
  movingAverageCost: "10.000000",
  productId: "11111111-1111-4111-8111-111111111111",
  productName,
  productStatus: "active",
  quantity: 5,
  sku: null,
  updatedAt: "2026-10-09T12:00:00.000Z",
  values: [],
  variantId,
  version: 3,
  ...more,
});

const device = () => ({
  dataVersion: 1,
  online: false,
  runtime: {
    context: () => ({}),
    localDataChanged: () => undefined,
    refreshCounts: () => Promise.resolve(),
    syncNow: () => Promise.resolve(),
  },
  stores: { outbox: {}, writer: {} },
});

const COST_LABEL = /^Custo de cada unidade/;
const RECEIVED = "Recebimento registrado.";
const NOTHING_FOR_QUERY = /^Nenhuma variante .*“nada”/;

beforeEach(() => {
  vi.useFakeTimers({
    now: new Date("2026-11-04T01:30:00.000Z"),
    toFake: ["Date"],
  });
  world.entries = [stockEntry(SHIRT, "Camiseta"), stockEntry(MUG, "Caneca")];
  world.holds = () => false;
  world.releases = [];
  world.workspace = null;
  world.receiveStock.mockReset();
  world.receiveStock.mockResolvedValue({
    balance: {
      movingAverageCost: "10.000000",
      quantity: 13,
      variantId: SHIRT,
      version: 4,
    },
    movement: { createdAt: "2026-11-04T01:30:00.000Z" },
    replayed: false,
  });
  localStorage.clear();
  window.history.replaceState(null, "", "/inventory");
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  localStorage.clear();
  window.history.replaceState(null, "", "/");
});

const page = () => (
  <StaticOrganizationProvider organization={ORGANIZATION}>
    <main id="conteudo" tabIndex={-1}>
      <InventoryPage />
    </main>
  </StaticOrganizationProvider>
);

const press = (name: string) =>
  fireEvent.click(screen.getByRole("button", { name }));
const type = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const search = (query: string) => type("Buscar no estoque", query);
const stockRows = () => [...document.querySelectorAll("[data-stock-row]")];
const rowOf = (name: string) =>
  stockRows().find((row) => row.textContent?.includes(name));
const figure = (name: string, at: number) =>
  rowOf(name)?.querySelectorAll("dl dd")[at]?.textContent;
const balanceOf = (name: string) => figure(name, 0);
const costOf = (name: string) => figure(name, 1);
const successShown = () => screen.queryByText(RECEIVED) !== null;

async function typeReceipt(open = "Receber estoque de") {
  const view = render(page());
  await screen.findByText("Camiseta");
  press(`${open} Camiseta, Variante padrão`);
  type("Quantidade recebida", "8");
  type(COST_LABEL, "12,50");
  return view;
}

async function searchAway() {
  search("nada");
  await screen.findByText(NOTHING_FOR_QUERY);
}

async function recordOnKeptRow(open?: string) {
  await typeReceipt(open);
  await searchAway();
  press("Revisar");
  press("Confirmar recebimento");
  await screen.findByText(RECEIVED);
}

async function releaseRead(at: number) {
  await act(async () => {
    world.releases[at]?.();
    // the answer is applied in a later microtask than the release
    await Promise.resolve();
  });
}

describe("o resultado numa linha mantida", () => {
  it("sai quando os arquivados deixam de ser incluídos e a lista lida assim não traz a linha", async () => {
    window.history.replaceState(null, "", "/inventory?arquivados=1");
    await recordOnKeptRow();
    press("Tirar o filtro Arquivados incluídos");
    await waitFor(() => expect(successShown()).toBe(false));
    expect(stockRows()).toHaveLength(0);
  });

  it("sai quando o filtro de custo é tirado e a lista lida assim não traz a linha", async () => {
    window.history.replaceState(null, "", "/inventory?filtro=sem-custo");
    world.entries = [
      // with units and no cost the panel asks for the cost first, and does not receive
      stockEntry(SHIRT, "Camiseta", { movingAverageCost: null, quantity: 0 }),
    ];
    await recordOnKeptRow("Dar entrada no estoque de");
    press("Tirar o filtro Custo desconhecido");
    await waitFor(() => expect(successShown()).toBe(false));
    expect(stockRows()).toHaveLength(0);
  });

  it("fica enquanto a lista da busca nova não chega, e sai quando ela chega", async () => {
    await recordOnKeptRow();
    world.holds = (input) => input.query === "outra";
    search("outra");
    expect(successShown()).toBe(true);
    await waitFor(() => expect(world.releases).toHaveLength(1));
    expect(successShown()).toBe(true);
    await releaseRead(0);
    await waitFor(() => expect(successShown()).toBe(false));
    expect(stockRows()).toHaveLength(0);
  });
});

describe("o saldo da linha mantida", () => {
  it("é lido de novo a cada Atualizar, e não só quando ela sai da lista", async () => {
    await typeReceipt();
    await searchAway();
    world.entries = [stockEntry(SHIRT, "Camiseta", { quantity: 6 })];
    press("Atualizar");
    await waitFor(() => expect(balanceOf("Camiseta")).toBe("6"));
    world.entries = [stockEntry(SHIRT, "Camiseta", { quantity: 8 })];
    press("Atualizar");
    await waitFor(() => expect(balanceOf("Camiseta")).toBe("8"));
  });

  it("não volta ao antigo quando uma releitura atrasada chega depois da mais nova", async () => {
    await typeReceipt();
    world.entries = [stockEntry(SHIRT, "Camiseta", { quantity: 4 })];
    await searchAway();
    // the first read of the kept row is answered before any read is held
    await waitFor(() => expect(balanceOf("Camiseta")).toBe("4"));
    world.holds = (input) => input.variantIds !== undefined;
    world.entries = [stockEntry(SHIRT, "Camiseta", { quantity: 6 })];
    press("Atualizar");
    await waitFor(() => expect(world.releases).toHaveLength(1));
    world.entries = [stockEntry(SHIRT, "Camiseta", { quantity: 8 })];
    press("Atualizar");
    await waitFor(() => expect(world.releases).toHaveLength(2));
    await releaseRead(1);
    expect(balanceOf("Camiseta")).toBe("8");
    await releaseRead(0);
    expect(balanceOf("Camiseta")).toBe("8");
  });
});

describe("o custo da linha mantida depois de voltar a conexão", () => {
  function reconnect(view: ReturnType<typeof render>) {
    world.workspace = null;
    view.rerender(page());
  }

  it("lida só do aparelho, continua dizendo Só com conexão enquanto o servidor não a traz", async () => {
    world.workspace = device();
    const view = await typeReceipt();
    world.entries = [stockEntry(CAP, "Boné")];
    world.holds = (input) => input.variantIds !== undefined;
    reconnect(view);
    await screen.findByText("Boné");
    expect(costOf("Camiseta")).toBe("Só com conexão");
  });

  it("relida no aparelho fora da busca, também não vira Custo desconhecido", async () => {
    world.workspace = device();
    const view = await typeReceipt();
    world.entries = [stockEntry(SHIRT, "Camiseta", { quantity: 9 })];
    await searchAway();
    await waitFor(() => expect(balanceOf("Camiseta")).toBe("9"));
    world.holds = (input) => input.variantIds !== undefined;
    reconnect(view);
    await waitFor(() => expect(world.releases.length).toBeGreaterThan(0));
    expect(costOf("Camiseta")).toBe("Só com conexão");
  });

  it("trazida pela lista do servidor, mostra o custo também ao sair da busca", async () => {
    world.workspace = device();
    const view = await typeReceipt();
    expect(costOf("Camiseta")).toBe("Só com conexão");
    reconnect(view);
    await waitFor(() => expect(costOf("Camiseta")).toContain("10,00"));
    world.entries = [stockEntry(SHIRT, "Camiseta", { quantity: 9 })];
    await searchAway();
    // the new balance shows that the read of the kept row has arrived
    await waitFor(() => expect(balanceOf("Camiseta")).toBe("9"));
    expect(costOf("Camiseta")).toContain("10,00");
  });
});
