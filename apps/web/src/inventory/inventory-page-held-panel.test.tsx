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
import { InventoryPage } from "./inventory-page";

/** The page with its own hooks and panel: only the server, the device and the connection are stood in for. */
const world = vi.hoisted(() => ({
  entries: [] as InventoryBalanceEntryReadModel[],
  failing: false,
  pageSize: Number.POSITIVE_INFINITY,
  queue: vi.fn(),
  rpc: {
    getBalance: vi.fn(),
    inventoryCount: vi.fn(),
    receiveStock: vi.fn(),
    writeOffStock: vi.fn(),
  },
  workspace: null as unknown,
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    inventory: {
      ...world.rpc,
      listBalances: (input: {
        cost?: string;
        cursor?: string;
        query?: string;
        stock: string;
        variantIds?: string[];
      }) => {
        const found = world.entries.filter(
          (entry) =>
            (input.variantIds?.includes(entry.variantId) ?? true) &&
            (input.stock !== "without_stock" || entry.quantity === 0) &&
            (input.cost !== "unknown" || entry.movingAverageCost === null) &&
            entry.productName
              .toLowerCase()
              .includes((input.query ?? "").toLowerCase())
        );
        if (world.failing) {
          return Promise.reject(new Error("no answer"));
        }
        const from = Number(input.cursor ?? 0);
        const to = from + world.pageSize;
        return Promise.resolve({
          entries: found.slice(from, to),
          nextCursor: to < found.length ? String(to) : null,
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
  readLocalCatalog: () =>
    Promise.resolve(
      world.entries.map((entry) => ({ ...entry, movingAverageCost: null }))
    ),
}));
vi.mock("./queue-offline-stock", () => ({ queueOfflineStock: world.queue }));
// a pill taken out stays on the page while its exit runs, which never ends here
vi.mock("@/lib/motion-level", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/motion-level")>()),
  useMotionLevel: () => "none" as const,
}));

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

const recorded = (variantId: string, quantity: number) => ({
  balance: {
    movingAverageCost: "10.000000",
    quantity,
    variantId,
    version: 4,
  },
  movement: { createdAt: "2026-11-04T01:30:00.000Z" },
  replayed: false,
});

const device = (dataVersion: number) => ({
  dataVersion,
  online: false,
  runtime: {
    context: () => ({}),
    localDataChanged: () => undefined,
    refreshCounts: () => Promise.resolve(),
    syncNow: () => Promise.resolve(),
  },
  stores: { outbox: {}, writer: {} },
});

const KEPT_NOTE =
  "Fora da busca ou do filtro de agora. Continua aqui porque há um lançamento sem terminar.";
const COST_LABEL = /^Custo de cada unidade/;
const WITHOUT_STOCK = /1\svariante\ssem\ssaldo/;
const ON_DEVICE = /guardado neste aparelho/;
const NOTHING_FOUND = "Nenhuma variante com “nada”.";

beforeEach(() => {
  vi.useFakeTimers({
    now: new Date("2026-11-04T01:30:00.000Z"),
    toFake: ["Date"],
  });
  world.entries = [stockEntry(SHIRT, "Camiseta"), stockEntry(MUG, "Caneca")];
  world.failing = false;
  world.pageSize = Number.POSITIVE_INFINITY;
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

const page = () => (
  <StaticOrganizationProvider organization={ORGANIZATION}>
    <main id="conteudo" tabIndex={-1}>
      <InventoryPage />
    </main>
  </StaticOrganizationProvider>
);

async function open(firstRow = "Camiseta") {
  const view = render(page());
  await screen.findByText(firstRow);
  return view;
}

const button = (name: string) => screen.getByRole("button", { name });
const press = (name: string) => fireEvent.click(button(name));
const type = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const fieldValue = (label: string | RegExp) =>
  screen.getByLabelText<HTMLInputElement>(label).value;
const search = (query: string) => type("Buscar no estoque", query);
const rowButton = (verb: string, name: string) =>
  `${verb} ${name}, Variante padrão`;
const off = (name: string) =>
  button(name).getAttribute("aria-disabled") === "true";
const keptNote = () => screen.queryByText(KEPT_NOTE);
const stockRows = () => [...document.querySelectorAll("[data-stock-row]")];
const rowsOf = (name: string) =>
  stockRows().filter((row) => row.textContent?.includes(name));
const balanceOf = (name: string) =>
  rowsOf(name)[0]?.querySelector("dl dd")?.textContent;

function typeReceipt() {
  press(rowButton("Receber estoque de", "Camiseta"));
  type("Quantidade recebida", "8");
  type(COST_LABEL, "12,50");
}

function receiptKept() {
  expect(screen.getByRole("region", { name: "Receber estoque" })).toBeTruthy();
  expect(fieldValue("Quantidade recebida")).toBe("8");
  expect(fieldValue(COST_LABEL)).toBe("12,50");
}

async function searchAway() {
  search("nada");
  await screen.findByText(NOTHING_FOUND);
}

describe("o digitado não sai da tela", () => {
  it("Receber continua com os valores numa busca sem resultado, e a linha diz por quê", async () => {
    await open();
    typeReceipt();
    expect(keptNote()).toBeNull();
    await searchAway();
    receiptKept();
    expect(keptNote()).not.toBeNull();
    expect(screen.getByText("0 variantes")).toBeTruthy();
    expect(stockRows()).toHaveLength(1);
  });

  it("a linha mantida aparece uma vez só quando a busca volta a casar com ela", async () => {
    await open();
    typeReceipt();
    search("Caneca");
    await waitFor(() => expect(keptNote()).not.toBeNull());
    expect(off(rowButton("Receber estoque de", "Caneca"))).toBe(true);
    search("Cami");
    await waitFor(() => expect(keptNote()).toBeNull());
    expect(rowsOf("Camiseta")).toHaveLength(1);
    receiptKept();
  });

  it("Contar continua com a quantidade contada e o passo da revisão", async () => {
    await open();
    press(rowButton("Contar estoque de", "Camiseta"));
    type("Quantidade contada", "3");
    press("Revisar");
    await searchAway();
    expect(fieldValue("Quantidade contada")).toBe("3");
    expect(
      screen.getByRole("region", { name: "Resumo da revisão" })
    ).toBeTruthy();
  });

  it("Baixar continua com a quantidade e a observação", async () => {
    await open();
    press(rowButton("Baixar estoque de", "Camiseta"));
    type("Quantidade a baixar", "2");
    type("Observação Opcional", "caiu");
    await searchAway();
    expect(fieldValue("Quantidade a baixar")).toBe("2");
    expect(fieldValue("Observação Opcional")).toBe("caiu");
  });

  it("o atalho de Precisa de ação não tira o painel", async () => {
    world.entries = [
      stockEntry(SHIRT, "Camiseta"),
      stockEntry(MUG, "Caneca", { quantity: 0 }),
    ];
    await open();
    typeReceipt();
    fireEvent.click(await screen.findByRole("link", { name: WITHOUT_STOCK }));
    await screen.findByText("1 variante");
    receiptKept();
    expect(keptNote()).not.toBeNull();
  });

  it("tirar e trocar de filtro não tira o painel", async () => {
    window.history.replaceState(null, "", "/inventory?filtro=sem-custo");
    world.entries = [
      stockEntry(SHIRT, "Camiseta", { movingAverageCost: null }),
      stockEntry(MUG, "Caneca"),
    ];
    await open();
    press(rowButton("Baixar estoque de", "Camiseta"));
    type("Quantidade a baixar", "2");
    press("Tirar o filtro Custo desconhecido");
    await screen.findByText("2 variantes");
    expect(fieldValue("Quantidade a baixar")).toBe("2");
    expect(rowsOf("Camiseta")).toHaveLength(1);
  });

  it("a releitura que não traz mais a linha não tira o painel", async () => {
    await open();
    typeReceipt();
    world.entries = [stockEntry(MUG, "Caneca")];
    press("Atualizar");
    await screen.findByText("1 variante");
    receiptKept();
    expect(stockRows()).toHaveLength(2);
    // no search and no filter: the row is not said to be outside one
    expect(keptNote()).toBeNull();
  });

  it("a linha mantida mostra o saldo de agora, não o de quando saiu da lista", async () => {
    window.history.replaceState(null, "", "/inventory?filtro=sem-saldo");
    world.entries = [stockEntry(SHIRT, "Camiseta", { quantity: 0 })];
    world.rpc.receiveStock.mockRejectedValue(new TypeError("Failed to fetch"));
    await open();
    typeReceipt();
    press("Revisar");
    press("Confirmar recebimento");
    await screen.findByRole("button", { name: "Descartar esta tentativa" });
    // the server did record it
    world.entries = [stockEntry(SHIRT, "Camiseta", { quantity: 8 })];
    press("Atualizar");
    await waitFor(() => expect(balanceOf("Camiseta")).toBe("8"));
    expect(keptNote()).not.toBeNull();
  });

  it("a releitura que não traz variante nenhuma não troca o painel pelo vazio", async () => {
    await open();
    typeReceipt();
    world.entries = [];
    press("Atualizar");
    await screen.findByText("0 variantes");
    receiptKept();
    expect(screen.queryByText("Nenhuma variante cadastrada.")).toBeNull();
  });

  it("a busca que falha não tira o painel, e nada é dito sobre ela na linha", async () => {
    await open();
    typeReceipt();
    world.failing = true;
    search("Caneca");
    await screen.findByRole(
      "button",
      { name: "Tentar novamente" },
      { timeout: 10_000 }
    );
    receiptKept();
    expect(keptNote()).toBeNull();
    world.failing = false;
    press("Tentar novamente");
    await waitFor(() => expect(keptNote()).not.toBeNull());
    receiptKept();
  }, 15_000);

  it("com a linha mantida, Carregar mais leva o foco à primeira linha nova", async () => {
    world.entries = [
      stockEntry(SHIRT, "Camiseta"),
      stockEntry(MUG, "Caneca"),
      stockEntry(CAP, "Boné"),
    ];
    world.pageSize = 2;
    await open();
    typeReceipt();
    world.entries = [
      stockEntry(MUG, "Caneca"),
      stockEntry(CAP, "Boné"),
      stockEntry("0199c2d0-0000-7000-8000-00000000b004", "Agenda"),
    ];
    press("Atualizar");
    await waitFor(() =>
      expect(stockRows()[0]?.textContent).toContain("Camiseta")
    );
    const more = await screen.findByRole("button", { name: "Carregar mais" });
    more.focus();
    fireEvent.click(more);
    await screen.findByText("Agenda");
    // the focus moves in an effect, after the rows are on the page
    await waitFor(() =>
      expect(rowsOf("Agenda")[0]?.contains(document.activeElement)).toBe(true)
    );
    receiptKept();
  });
});

describe("com o envio em andamento ou em dúvida", () => {
  beforeEach(() => {
    world.entries = [
      stockEntry(SHIRT, "Camiseta"),
      stockEntry(MUG, "Caneca", { quantity: 0 }),
    ];
  });

  async function confirmReceipt() {
    await open();
    typeReceipt();
    press("Revisar");
    press("Confirmar recebimento");
  }

  async function tryEveryWayOut() {
    await searchAway();
    fireEvent.click(screen.getByRole("link", { name: WITHOUT_STOCK }));
    await screen.findByText("1 variante");
    press("Tirar o filtro Saldo");
    search("");
    await screen.findByText("2 variantes");
    world.entries = [stockEntry(MUG, "Caneca", { quantity: 0 })];
    press("Atualizar");
    await waitFor(() => expect(stockRows()).toHaveLength(2));
  }

  it("enviando: o painel fica e nada é enviado de novo", async () => {
    world.rpc.receiveStock.mockReturnValue(new Promise(() => undefined));
    await confirmReceipt();
    await tryEveryWayOut();
    receiptKept();
    expect(button("Registrando…").hasAttribute("disabled")).toBe(true);
    expect(world.rpc.receiveStock).toHaveBeenCalledTimes(1);
  });

  it("em dúvida: o aviso continua travado e nada é enviado de novo", async () => {
    world.rpc.receiveStock.mockRejectedValue(new TypeError("Failed to fetch"));
    await confirmReceipt();
    await screen.findByRole("button", { name: "Descartar esta tentativa" });
    await tryEveryWayOut();
    receiptKept();
    expect(button("Tentar novamente")).toBeTruthy();
    expect(button("Descartar esta tentativa")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Fechar" })).toBeNull();
    expect(world.rpc.receiveStock).toHaveBeenCalledTimes(1);
  });

  it("descartar numa linha mantida deixa o formulário novo na tela, com o foco nele", async () => {
    world.rpc.receiveStock.mockRejectedValue(new TypeError("Failed to fetch"));
    await confirmReceipt();
    await screen.findByRole("button", { name: "Descartar esta tentativa" });
    await searchAway();
    press("Descartar esta tentativa");
    press("Descartar movimento");
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByLabelText("Quantidade recebida")
      )
    );
    expect(fieldValue("Quantidade recebida")).toBe("1");
    expect(keptNote()).toBeNull();
  });
});

describe("quando a linha mantida pode sair", () => {
  it("sem nada digitado, sai com a linha como hoje", async () => {
    await open();
    press(rowButton("Receber estoque de", "Camiseta"));
    await searchAway();
    expect(
      screen.queryByRole("region", { name: "Receber estoque" })
    ).toBeNull();
    expect(stockRows()).toHaveLength(0);
  });

  it("apagar o digitado não some com o painel no meio da edição; a busca seguinte, sim", async () => {
    await open();
    press(rowButton("Contar estoque de", "Camiseta"));
    type("Quantidade contada", "3");
    await searchAway();
    type("Quantidade contada", "");
    expect(screen.getByRole("region", { name: "Contar estoque" })).toBeTruthy();
    expect(keptNote()).toBeNull();
    search("outra");
    await screen.findByText("Nenhuma variante com “outra”.");
    expect(screen.queryByRole("region", { name: "Contar estoque" })).toBeNull();
  });

  it("fechar tira a linha, religa os botões e não deixa o foco no corpo da página", async () => {
    await open();
    typeReceipt();
    search("Caneca");
    await waitFor(() => expect(keptNote()).not.toBeNull());
    button("Fechar").focus();
    press("Fechar");
    expect(rowsOf("Camiseta")).toHaveLength(0);
    expect(off(rowButton("Receber estoque de", "Caneca"))).toBe(false);
    await waitFor(() =>
      expect(document.activeElement).toBe(document.getElementById("conteudo"))
    );
  });

  it("o sucesso fica à vista, com o saldo novo, até a busca mudar", async () => {
    world.rpc.receiveStock.mockImplementation(() => {
      world.entries = [stockEntry(SHIRT, "Camiseta", { quantity: 13 })];
      return Promise.resolve(recorded(SHIRT, 13));
    });
    await open();
    typeReceipt();
    await searchAway();
    press("Revisar");
    press("Confirmar recebimento");
    await screen.findByText("Recebimento registrado.");
    await waitFor(() => expect(keptNote()).toBeNull());
    expect(balanceOf("Camiseta")).toBe("13");
    search("outra");
    await screen.findByText("Nenhuma variante com “outra”.");
    expect(screen.queryByText("Recebimento registrado.")).toBeNull();
    expect(stockRows()).toHaveLength(0);
  });

  it("o sucesso não depende de a busca em andamento chegar antes ou depois da resposta", async () => {
    let answer: (value: unknown) => void = () => undefined;
    world.rpc.receiveStock.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      })
    );
    await open();
    typeReceipt();
    press("Revisar");
    press("Confirmar recebimento");
    search("nada");
    answer(recorded(SHIRT, 13));
    await screen.findByText("Recebimento registrado.");
    await screen.findByText(NOTHING_FOUND);
    expect(screen.getByText("Recebimento registrado.")).toBeTruthy();
    // the next search takes it out, and typing again does not bring it back
    search("outra");
    await screen.findByText("Nenhuma variante com “outra”.");
    search("outras");
    expect(stockRows()).toHaveLength(0);
  });

  it("voltar ao filtro de antes não traz de volta a linha cujo lançamento já terminou", async () => {
    window.history.replaceState(null, "", "/inventory?filtro=sem-saldo");
    const mug = stockEntry(MUG, "Caneca", { quantity: 0 });
    world.entries = [stockEntry(SHIRT, "Camiseta", { quantity: 0 }), mug];
    world.rpc.receiveStock.mockImplementation(() => {
      world.entries = [stockEntry(SHIRT, "Camiseta", { quantity: 8 }), mug];
      return Promise.resolve(recorded(SHIRT, 8));
    });
    await open();
    typeReceipt();
    press("Revisar");
    press("Confirmar recebimento");
    await screen.findByText("Recebimento registrado.");
    press("Tirar o filtro Saldo");
    await screen.findByText("2 variantes");
    fireEvent.click(await screen.findByRole("link", { name: WITHOUT_STOCK }));
    await screen.findByText("1 variante");
    expect(stockRows()).toHaveLength(1);
    expect(screen.queryByText("Recebimento registrado.")).toBeNull();
  });

  it("sem conexão, o movimento guardado numa linha mantida mostra o resultado e o saldo do aparelho", async () => {
    world.workspace = device(1);
    // the device's copy carries the queued movement from then on
    world.queue.mockImplementation(() => {
      world.entries = [stockEntry(SHIRT, "Camiseta", { quantity: 13 })];
      return Promise.resolve({
        balance: { ...recorded(SHIRT, 13).balance, movingAverageCost: null },
        replayed: false,
      });
    });
    const view = await open();
    typeReceipt();
    search("nada");
    await screen.findByText(NOTHING_FOUND);
    press("Revisar");
    press("Confirmar recebimento");
    await screen.findByText(ON_DEVICE);
    // the device's copy changed, so the list is read again, as the runtime asks
    world.workspace = device(2);
    view.rerender(page());
    await screen.findByText(NOTHING_FOUND);
    expect(screen.getByText(ON_DEVICE)).toBeTruthy();
    expect(balanceOf("Camiseta")).toBe("13");
  });
});

describe("a confirmação de descarte", () => {
  it("manda conferir o saldo e o último movimento", async () => {
    world.rpc.receiveStock.mockRejectedValue(new TypeError("Failed to fetch"));
    await open();
    typeReceipt();
    press("Revisar");
    press("Confirmar recebimento");
    fireEvent.click(
      await screen.findByRole("button", { name: "Descartar esta tentativa" })
    );
    const region = screen.getByRole("region", { name: "Receber estoque" });
    const question = within(region).getByText(
      "Este movimento pode já ter sido registrado."
    ).parentElement;
    expect(question?.textContent).toBe(
      "Este movimento pode já ter sido registrado. Se você descartar e refizer, ele pode ficar duplicado. Descarte só depois de conferir o saldo e o último movimento."
    );
  });
});
