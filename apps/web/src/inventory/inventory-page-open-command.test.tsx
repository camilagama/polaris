// @vitest-environment happy-dom
import type { InventoryBalanceEntryReadModel } from "@polaris/contracts";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { LIST_REFRESHING_TEXT } from "../lib/list-refresh-text";
import { InventoryPage } from "./inventory-page";

/** The page with its own hooks: only the server, the device and the connection are stood in for. */
const world = vi.hoisted(() => ({
  entries: [] as InventoryBalanceEntryReadModel[],
  localReads: 0,
  queue: vi.fn(),
  rpc: {
    getBalance: vi.fn(),
    inventoryCount: vi.fn(),
    receiveStock: vi.fn(),
  },
  stallLocalReadAfter: Number.POSITIVE_INFINITY,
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
  readLocalCatalog: () => {
    world.localReads += 1;
    return world.localReads > world.stallLocalReadAfter
      ? new Promise(() => undefined)
      : Promise.resolve(
          world.entries.map((entry) => ({ ...entry, movingAverageCost: null }))
        );
  },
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
const OLD = "0199c2d0-0000-7000-8000-00000000b003";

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
const UNKNOWN_COST = /sem\scusto/;
const WITHOUT_STOCK = /1\svariante\ssem\ssaldo/;
const UNKNOWN_COST_BLOCK =
  "Antes de receber, informe o custo das unidades que você já tem.";
const ZERO_BALANCE = /^0(?!\d)/;
const LIST_UPDATED = /Atualizamos a lista\./;
const KEPT = /guardado neste aparelho/;

beforeEach(() => {
  // 22:30 of the 3rd in the store's zone, already the 4th in UTC
  vi.useFakeTimers({
    now: new Date("2026-11-04T01:30:00.000Z"),
    toFake: ["Date"],
  });
  world.entries = [stockEntry(SHIRT, "Camiseta"), stockEntry(MUG, "Caneca")];
  world.localReads = 0;
  world.stallLocalReadAfter = Number.POSITIVE_INFINITY;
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
const row = (name: string) => {
  const found = screen.getByText(name).closest("li");
  if (!found) {
    throw new Error(`no row for ${name}`);
  }
  return found;
};
const balanceOf = (name: string) =>
  row(name).querySelector("dl dd")?.textContent;
const off = (name: string) =>
  button(name).getAttribute("aria-disabled") === "true";
const panel = (name: string) => screen.getByRole("region", { name });

const openProductLink = (name: string) =>
  screen.queryByRole("link", {
    name: `${name}, Variante padrão. Abrir o produto`,
  });
const rowButton = (verb: string, name: string) =>
  `${verb} ${name}, Variante padrão`;

async function fromTheSale(quantity = 3) {
  world.entries = [
    ...world.entries,
    stockEntry(OLD, "Boné antigo", {
      movingAverageCost: null,
      productStatus: "archived",
    }),
  ];
  window.history.replaceState(
    null,
    "",
    `/inventory?entrada=${OLD}&de=venda&quantidade=${quantity}`
  );
  await open();
  return screen.findByRole("region", { name: "Receber estoque" });
}

describe("com o painel aberto numa linha", () => {
  it("as outras linhas ficam com os botões desligados e o nome sem link para o produto", async () => {
    await open();
    expect(openProductLink("Caneca")).not.toBeNull();
    press(rowButton("Contar estoque de", "Camiseta"));
    expect(off(rowButton("Receber estoque de", "Caneca"))).toBe(true);
    expect(openProductLink("Caneca")).toBeNull();
    expect(openProductLink("Camiseta")).toBeNull();
  });

  it("fechar o Contar devolve o foco ao Contar da linha", async () => {
    await open();
    press(rowButton("Contar estoque de", "Camiseta"));
    press("Fechar");
    await waitFor(() =>
      expect(document.activeElement).toBe(
        button(rowButton("Contar estoque de", "Camiseta"))
      )
    );
  });

  it("Informar custo, de dentro do receber, troca o painel para o do custo", async () => {
    world.entries = [
      stockEntry(SHIRT, "Camiseta", { movingAverageCost: null }),
    ];
    await open();
    press(rowButton("Receber estoque de", "Camiseta"));
    fireEvent.click(
      within(panel("Receber estoque")).getByRole("button", {
        name: rowButton("Informar custo de", "Camiseta"),
      })
    );
    expect(panel("Informar custo")).toBeTruthy();
    expect(screen.queryByLabelText("Quantidade recebida")).toBeNull();
  });

  it("quando a busca tira a linha do painel, os botões das que ficam religam", async () => {
    await open();
    press(rowButton("Contar estoque de", "Camiseta"));
    expect(off(rowButton("Receber estoque de", "Caneca"))).toBe(true);
    type("Buscar no estoque", "Caneca");
    await waitFor(() => expect(screen.queryByText("Camiseta")).toBeNull());
    expect(off(rowButton("Receber estoque de", "Caneca"))).toBe(false);
  });
});

describe("o painel do link da venda, de uma variante fora da lista", () => {
  it("abre com a quantidade que falta e desliga os botões das linhas", async () => {
    await fromTheSale(3);
    expect(
      screen.getByLabelText<HTMLInputElement>("Quantidade recebida").value
    ).toBe("3");
    expect(off(rowButton("Receber estoque de", "Caneca"))).toBe(true);
  });

  it("Informar custo mantém o painel na tela, agora o do custo", async () => {
    const receive = await fromTheSale();
    fireEvent.click(
      within(receive).getByRole("button", {
        name: rowButton("Informar custo de", "Boné antigo"),
      })
    );
    expect(panel("Informar custo")).toBeTruthy();
  });

  it("ao fechar, o foco vai ao conteúdo", async () => {
    await fromTheSale();
    press("Fechar");
    await waitFor(() =>
      expect(document.activeElement).toBe(document.getElementById("conteudo"))
    );
  });
});

describe("o que muda na tela depois de um movimento", () => {
  it("o recebimento muda o saldo da linha e tira o aviso de sem saldo", async () => {
    world.entries = [stockEntry(SHIRT, "Camiseta", { quantity: 0 })];
    world.rpc.receiveStock.mockImplementation(() => {
      world.entries = [stockEntry(SHIRT, "Camiseta", { quantity: 8 })];
      return Promise.resolve({
        balance: balance(SHIRT, 8),
        movement: { createdAt: "2026-11-04T01:30:00.000Z" },
        replayed: false,
      });
    });
    await open();
    await screen.findByRole("link", { name: WITHOUT_STOCK });
    press(rowButton("Receber estoque de", "Camiseta"));
    type("Quantidade recebida", "8");
    type(COST_LABEL, "10");
    press("Revisar");
    press("Confirmar recebimento");
    await screen.findByText("Recebimento registrado.");
    expect(balanceOf("Camiseta")).toBe("8");
    await waitFor(() =>
      expect(screen.queryByRole("link", { name: WITHOUT_STOCK })).toBeNull()
    );
    expect(world.rpc.receiveStock).toHaveBeenCalledWith(
      expect.objectContaining({ occurredOn: "2026-11-03" })
    );
  });

  it("Atualizar relê a lista e os avisos do topo", async () => {
    world.entries = [
      stockEntry(SHIRT, "Camiseta"),
      stockEntry(MUG, "Caneca", { movingAverageCost: null }),
    ];
    await open();
    await screen.findByRole("link", { name: UNKNOWN_COST });
    expect(screen.queryByRole("link", { name: WITHOUT_STOCK })).toBeNull();
    world.entries = [
      stockEntry(SHIRT, "Camiseta", { quantity: 0 }),
      stockEntry(MUG, "Caneca"),
    ];
    press("Atualizar");
    await screen.findByRole("link", { name: WITHOUT_STOCK });
    await waitFor(() => expect(balanceOf("Camiseta")).toMatch(ZERO_BALANCE));
  });

  it("a recusa de variante que sumiu relê a lista, e o aviso diz que atualizou", async () => {
    world.rpc.inventoryCount.mockRejectedValue({
      code: "CONFLICT",
      data: { reason: "inventory_variant_not_found" },
    });
    await open();
    press(rowButton("Contar estoque de", "Camiseta"));
    type("Quantidade contada", "4");
    press("Revisar");
    press("Confirmar contagem");
    expect(await screen.findByText(LIST_UPDATED)).toBeTruthy();
  });
});

describe("o Estoque sem conexão", () => {
  beforeEach(() => {
    world.workspace = OFFLINE;
  });

  it("o receber aberto pela linha não bloqueia por custo, que o aparelho não tem", async () => {
    await open();
    press(rowButton("Receber estoque de", "Camiseta"));
    expect(panel("Receber estoque")).toBeTruthy();
    expect(screen.queryByText(UNKNOWN_COST_BLOCK)).toBeNull();
    expect(off("Revisar")).toBe(false);
  });

  it("o receber aberto pelo link da venda também não bloqueia por custo", async () => {
    window.history.replaceState(null, "", `/inventory?entrada=${SHIRT}`);
    await open("Caneca");
    await screen.findByRole("region", { name: "Receber estoque" });
    expect(screen.queryByText(UNKNOWN_COST_BLOCK)).toBeNull();
    expect(off("Revisar")).toBe(false);
  });

  it("o movimento da linha fica no aparelho", async () => {
    world.queue.mockResolvedValue({
      balance: balance(SHIRT, 9),
      movement: { createdAt: "2026-11-04T01:30:00.000Z" },
      replayed: false,
    });
    await open();
    press(rowButton("Receber estoque de", "Camiseta"));
    type("Quantidade recebida", "4");
    type(COST_LABEL, "10");
    press("Revisar");
    press("Confirmar recebimento");
    expect(await screen.findByText(KEPT)).toBeTruthy();
    expect(world.rpc.receiveStock).not.toHaveBeenCalled();
  });

  it("reler o aparelho não troca a contagem pelo texto de atualizando", async () => {
    world.stallLocalReadAfter = 1;
    await open();
    press("Atualizar");
    await waitFor(() => expect(world.localReads).toBe(2));
    expect(screen.queryByText(LIST_REFRESHING_TEXT)).toBeNull();
    expect(screen.getByText("2 variantes")).toBeTruthy();
  });
});
