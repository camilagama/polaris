// @vitest-environment happy-dom
import type { InventoryBalanceEntryReadModel } from "@polaris/contracts";
import {
  cleanup,
  createEvent,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { InventoryPage } from "./inventory-page";

/** The page with its own hooks: only the server, the device and the connection are stood in for. */
const world = vi.hoisted(() => ({
  entries: [] as InventoryBalanceEntryReadModel[],
  queue: vi.fn(),
  rpc: {
    inventoryCount: vi.fn(),
    receiveStock: vi.fn(),
  },
  workspace: null as unknown,
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    inventory: {
      ...world.rpc,
      listBalances: (input: {
        cost?: string;
        productStatus: string;
        query?: string;
        stock: string;
        variantIds?: string[];
      }) =>
        Promise.resolve({
          entries: world.entries.filter(
            (entry) =>
              (input.productStatus === "all" ||
                entry.productStatus === input.productStatus) &&
              (input.stock !== "without_stock" || entry.quantity === 0) &&
              (input.cost !== "unknown" || entry.movingAverageCost === null) &&
              (input.variantIds?.includes(entry.variantId) ?? true) &&
              entry.productName
                .toLowerCase()
                .includes((input.query ?? "").toLowerCase())
          ),
          nextCursor: null,
        }),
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
    rows: InventoryBalanceEntryReadModel[],
    filters: { variantIds?: string[] }
  ) => ({
    entries: rows.filter(
      (candidate) => filters.variantIds?.includes(candidate.variantId) ?? true
    ),
    more: false,
  }),
  localStockEntries: (rows: InventoryBalanceEntryReadModel[]) => rows,
  readLocalCatalog: () => Promise.resolve(world.entries),
}));
vi.mock("./queue-offline-stock", () => ({ queueOfflineStock: world.queue }));

const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};
const SHIRT = "0199c2d0-0000-7000-8000-00000000b001";
const MUG = "0199c2d0-0000-7000-8000-00000000b002";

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

const balance = (variantId: string, quantity: number) => ({
  movingAverageCost: "10.000000",
  quantity,
  variantId,
  version: 4,
});

const OFFLINE = {
  dataVersion: 1,
  online: false,
  runtime: {
    context: () => ({}),
    localDataChanged: () => undefined,
    refreshCounts: () => Promise.resolve(),
    syncNow: () => Promise.resolve(),
  },
  stores: { outbox: {}, writer: {} },
};

const COST_LABEL = /^Custo de cada unidade/;
const UNIT_COST_LABEL = /^Custo/;
const KEPT = /guardado neste aparelho/;
const BALANCE_LINE = /^Saldo:/;
const BACK = "Voltar para a venda";
const CONFIRM = /^Confirmar/;

beforeEach(() => {
  // 22:30 of the 3rd in the store's zone, already the 4th in UTC
  vi.useFakeTimers({
    now: new Date("2026-11-04T01:30:00.000Z"),
    toFake: ["Date"],
  });
  world.entries = [stockEntry(SHIRT, "Camiseta"), stockEntry(MUG, "Caneca")];
  world.workspace = null;
  window.history.replaceState(null, "", "/inventory");
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  localStorage.clear();
  world.queue.mockReset();
  for (const mock of Object.values(world.rpc)) {
    mock.mockReset();
  }
  window.history.replaceState(null, "", "/");
});

async function open(firstRow = "Camiseta") {
  render(
    <StaticOrganizationProvider organization={ORGANIZATION}>
      <main id="conteudo" tabIndex={-1}>
        <InventoryPage />
      </main>
    </StaticOrganizationProvider>
  );
  await screen.findByText(firstRow);
}

const button = (name: string) => screen.getByRole("button", { name });
const press = (name: string) => fireEvent.click(button(name));
const type = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const panel = (name: string) => screen.getByRole("region", { name });
const rowButton = (verb: string, name: string) =>
  `${verb} ${name}, Variante padrão`;

const sent = (variantId: string, quantity: number) => ({
  balance: balance(variantId, quantity),
  movement: { createdAt: "2026-11-04T01:30:00.000Z" },
  replayed: false,
});

const back = () => screen.queryByRole("link", { name: BACK });

async function openBySale(query = "&de=venda") {
  window.history.replaceState(null, "", `/inventory?entrada=${MUG}${query}`);
  await open();
  return screen.findByRole("region", { name: "Receber estoque" });
}

function confirmReceipt() {
  type("Quantidade recebida", "2");
  type(COST_LABEL, "10");
  press("Revisar");
  press("Confirmar recebimento");
}

async function succeed() {
  confirmReceipt();
  // the success is on screen once its message took the focus
  await waitFor(() =>
    expect(document.activeElement?.getAttribute("role")).toBe("status")
  );
  return panel("Receber estoque");
}

describe("o sucesso do painel aberto pelo link da venda", () => {
  beforeEach(() => {
    world.rpc.receiveStock.mockResolvedValue(sent(MUG, 7));
  });

  it("mostra o link de verdade para a venda, depois da mensagem e antes de Fechar", async () => {
    await openBySale();
    expect(back()).toBeNull();
    const done = await succeed();
    const link = within(done).getByRole("link", { name: BACK });
    expect(link.getAttribute("href")).toBe("/sales");
    expect(link.tabIndex).toBe(0);
    const status = within(done).getByRole("status");
    expect(document.activeElement).toBe(status);
    const close = within(done).getByRole("button", { name: "Fechar" });
    const stops = [...done.querySelectorAll("[tabindex], a[href], button")];
    expect(stops).toEqual([status, link, close]);
  });

  it("nada navega sozinho; o clique leva a /sales sem carregar a página", async () => {
    await openBySale();
    await succeed();
    expect(window.location.pathname).toBe("/inventory");
    const link = screen.getByRole("link", { name: BACK });
    const click = createEvent.click(link, { button: 0 });
    fireEvent(link, click);
    expect(click.defaultPrevented).toBe(true);
    expect(window.location.pathname).toBe("/sales");
    expect(world.rpc.receiveStock).toHaveBeenCalledTimes(1);
  });

  it("o clique com tecla fica com o navegador", async () => {
    await openBySale();
    await succeed();
    const link = screen.getByRole("link", { name: BACK });
    const click = createEvent.click(link, { button: 0, ctrlKey: true });
    fireEvent(link, click);
    expect(click.defaultPrevented).toBe(false);
  });

  it("Fechar ao lado do link fecha o painel e devolve o foco ao Receber da linha", async () => {
    await openBySale();
    await succeed();
    press("Fechar");
    expect(
      screen.queryByRole("region", { name: "Receber estoque" })
    ).toBeNull();
    expect(window.location.pathname).toBe("/inventory");
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("button", {
          name: rowButton("Receber estoque de", "Caneca"),
        })
      )
    );
  });

  it("o painel aberto depois por uma linha, fechado o da venda, não traz o link", async () => {
    await openBySale();
    press("Fechar");
    press(rowButton("Receber estoque de", "Caneca"));
    const done = await succeed();
    expect(within(done).getByRole("button", { name: "Fechar" })).toBeTruthy();
    expect(back()).toBeNull();
  });
});

describe("o sucesso sem a origem da venda", () => {
  beforeEach(() => {
    world.rpc.receiveStock.mockResolvedValue(sent(MUG, 7));
  });

  it("o painel aberto por uma linha da lista não mostra o link", async () => {
    await open();
    press(rowButton("Receber estoque de", "Caneca"));
    const done = await succeed();
    expect(within(done).getByRole("button", { name: "Fechar" })).toBeTruthy();
    expect(back()).toBeNull();
  });

  it.each([
    "",
    "&de=",
    "&de=Venda",
    "&de=vendas",
    "&de=%2Fsales",
    "&de=https%3A%2F%2Fexample.com",
  ])("o ?entrada= seguido de '%s' não mostra o link", async (query) => {
    await openBySale(query);
    await succeed();
    expect(back()).toBeNull();
  });
});

describe("o custo informado de dentro do painel da venda", () => {
  it("o sucesso do custo também leva o link", async () => {
    world.entries = [
      stockEntry(SHIRT, "Camiseta"),
      stockEntry(MUG, "Caneca", { movingAverageCost: null }),
    ];
    world.rpc.inventoryCount.mockResolvedValue(sent(MUG, 5));
    const receive = await openBySale();
    fireEvent.click(
      within(receive).getByRole("button", {
        name: rowButton("Informar custo de", "Caneca"),
      })
    );
    type(UNIT_COST_LABEL, "10");
    press("Revisar");
    fireEvent.click(
      within(panel("Informar custo")).getByRole("button", {
        name: CONFIRM,
      })
    );
    await waitFor(() => expect(back()).not.toBeNull());
    expect(panel("Informar custo").contains(back())).toBe(true);
  });
});

describe("o movimento guardado sem conexão pelo link da venda", () => {
  beforeEach(() => {
    world.workspace = OFFLINE;
    world.queue.mockResolvedValue(sent(MUG, 7));
  });

  it("o link vem junto da mensagem de guardado, sem linha de saldo do servidor", async () => {
    await openBySale();
    const done = await succeed();
    const status = within(done).getByRole("status");
    expect(status.textContent).toMatch(KEPT);
    expect(within(status).queryByText(BALANCE_LINE)).toBeNull();
    expect(
      within(done).getByRole("link", { name: BACK }).getAttribute("href")
    ).toBe("/sales");
    expect(world.rpc.receiveStock).not.toHaveBeenCalled();
  });
});
