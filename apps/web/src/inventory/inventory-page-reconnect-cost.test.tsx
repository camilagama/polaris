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
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { InventoryPage } from "./inventory-page";

/** The page with its own hooks and panel: only the server, the device and the connection are stood in for. */
const world = vi.hoisted(() => ({
  entries: [] as InventoryBalanceEntryReadModel[],
  /** While true, a server read of the list waits for the test to answer or fail it. */
  holding: false,
  pending: [] as { answer: () => void; fail: () => void }[],
  workspace: null as unknown,
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    inventory: {
      getBalance: () =>
        Promise.resolve({
          movingAverageCost: null,
          quantity: 3,
          variantId: "0199c2d0-0000-7000-8000-00000000b002",
          version: 4,
        }),
      receiveStock: () =>
        Promise.reject(
          Object.assign(new Error("refused"), {
            code: "BAD_REQUEST",
            data: { reason: "inventory_cost_unavailable" },
            status: 400,
          })
        ),
      listBalances: (input: {
        cost?: string;
        query?: string;
        variantIds?: string[];
      }) => {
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
        if (!world.holding) {
          return Promise.resolve(page);
        }
        return new Promise((resolve, reject) => {
          world.pending.push({
            answer: () => resolve(page),
            fail: () => reject(new Error("no answer")),
          });
        });
      },
    },
    stockSettings: {
      get: () => Promise.resolve({ lowStockThreshold: null }),
    },
  },
}));
vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: <T,>(read: (signal?: AbortSignal) => Promise<T>) => read(),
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
const NO_COST = "Custo desconhecido";
const ONLY_ONLINE = "Só com conexão";
const COST_BLOCK =
  "Antes de receber, informe o custo das unidades que você já tem.";
const DEVICE_BALANCE = /custo médio só com conexão/;
const READ_FAILED = /Não foi possível carregar o estoque/;
const NO_COST_LIST_OFFLINE =
  "Sem conexão. A lista de variantes sem custo não carrega agora.";

beforeEach(() => {
  vi.useFakeTimers({
    now: new Date("2026-11-04T01:30:00.000Z"),
    toFake: ["Date"],
  });
  world.entries = [
    stockEntry(SHIRT, "Camiseta"),
    stockEntry(MUG, "Caneca", { movingAverageCost: null }),
  ];
  world.holding = false;
  world.pending = [];
  world.workspace = null;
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

const button = (name: string) => screen.getByRole("button", { name });
const press = (name: string) => fireEvent.click(button(name));
const rowButton = (verb: string, name: string) =>
  `${verb} ${name}, Variante padrão`;
const rowOf = (name: string) => {
  const row = [
    ...document.querySelectorAll<HTMLElement>("[data-stock-row]"),
  ].find((found) => found.textContent?.includes(name));
  if (!row) {
    throw new Error(`no row of ${name}`);
  }
  return row;
};
const costOf = (name: string) =>
  rowOf(name).querySelectorAll("dl dd")[1]?.textContent;
const offersCost = (name: string) =>
  screen.queryByRole("button", {
    name: rowButton("Informar custo de", name),
  }) !== null;

/** The device's copy on screen, with no connection. */
async function openOffline() {
  world.workspace = device();
  const view = render(page());
  await screen.findByText("Caneca");
  await waitFor(() => expect(costOf("Caneca")).toBe(ONLY_ONLINE));
  return view;
}

/** The connection is back and the server has not answered yet. */
async function reconnect(view: ReturnType<typeof render>) {
  world.holding = true;
  world.workspace = null;
  view.rerender(page());
  await waitFor(() => expect(world.pending.length).toBeGreaterThan(0));
}

const answerReads = () =>
  act(async () => {
    for (const read of world.pending.splice(0)) {
      read.answer();
    }
    await Promise.resolve();
  });

const failReads = () =>
  act(async () => {
    for (const read of world.pending.splice(0)) {
      read.fail();
    }
    await Promise.resolve();
  });

function expectCostOnlyOnline(name: string) {
  expect(costOf(name)).toBe(ONLY_ONLINE);
  expect(rowOf(name).textContent).not.toContain(NO_COST);
  expect(offersCost(name)).toBe(false);
}

function expectReceiveWithoutCostBlock(name: string) {
  const panel = screen.getByRole("region", { name: "Receber estoque" });
  expect(within(panel).queryByText(COST_BLOCK)).toBeNull();
  expect(
    screen
      .getByLabelText<HTMLInputElement>("Quantidade recebida")
      .matches(":disabled")
  ).toBe(false);
  expect(rowOf(name).contains(panel)).toBe(true);
}

describe("a conexão volta e o servidor ainda não respondeu", () => {
  it("a linha da cópia do aparelho não diz que o custo é desconhecido nem oferece informá-lo", async () => {
    const view = await openOffline();
    await reconnect(view);
    expectCostOnlyOnline("Caneca");
    expectCostOnlyOnline("Camiseta");
  });

  it("Receber, aberto sobre a cópia, não pede o custo", async () => {
    const view = await openOffline();
    await reconnect(view);
    press(rowButton("Receber estoque de", "Caneca"));
    expectReceiveWithoutCostBlock("Caneca");
  });

  it("com o filtro Custo desconhecido, não diz que todas as variantes têm custo", async () => {
    window.history.replaceState(null, "", "/inventory?filtro=sem-custo");
    world.workspace = device();
    const view = render(page());
    await screen.findByText(NO_COST_LIST_OFFLINE);
    await reconnect(view);
    expect(screen.getByText(NO_COST_LIST_OFFLINE)).toBeTruthy();
    expect(screen.queryByText("Todas as variantes têm custo.")).toBeNull();
    expect(screen.queryByText("0 variantes")).toBeNull();
  });
});

describe("a leitura do servidor chega", () => {
  it("a linha mostra o custo do servidor, e a variante sem custo volta a dizer que é desconhecido", async () => {
    const view = await openOffline();
    await reconnect(view);
    await answerReads();
    await waitFor(() => expect(costOf("Camiseta")).toContain("10,00"));
    expect(costOf("Caneca")).toBe(NO_COST);
    expect(offersCost("Caneca")).toBe(true);
    press(rowButton("Receber estoque de", "Caneca"));
    expect(screen.getByText(COST_BLOCK)).toBeTruthy();
  });

  it("o painel aberto depois dela, numa linha que veio da cópia, usa o custo do servidor", async () => {
    const view = await openOffline();
    await reconnect(view);
    await answerReads();
    await waitFor(() => expect(offersCost("Caneca")).toBe(true));
    press(rowButton("Receber estoque de", "Camiseta"));
    expect(screen.getByLabelText(COST_LABEL)).toBeTruthy();
    expect(screen.queryByText(DEVICE_BALANCE)).toBeNull();
  });
});

describe("o painel aberto antes de o servidor responder", () => {
  async function openedInTheWindow(verb: string, name: string) {
    const view = await openOffline();
    await reconnect(view);
    press(rowButton(verb, name));
  }
  const type = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const typed = (label: string) =>
    screen.getByLabelText<HTMLInputElement>(label).value;

  it("Receber numa variante sem custo passa a pedi-lo, com o digitado", async () => {
    await openedInTheWindow("Receber estoque de", "Caneca");
    type("Quantidade recebida", "8");
    await answerReads();
    const panel = screen.getByRole("region", { name: "Receber estoque" });
    await waitFor(() =>
      expect(within(panel).queryByText(COST_BLOCK)).not.toBeNull()
    );
    expect(
      within(panel).getByRole("button", {
        name: "Informar custo de Caneca, Variante padrão",
      })
    ).toBeTruthy();
    expect(typed("Quantidade recebida")).toBe("8");
  });

  it("aberto ainda sem conexão também passa a usar o custo quando o servidor responde", async () => {
    const view = await openOffline();
    press(rowButton("Receber estoque de", "Caneca"));
    await reconnect(view);
    expectReceiveWithoutCostBlock("Caneca");
    await answerReads();
    await waitFor(() => expect(screen.queryByText(COST_BLOCK)).not.toBeNull());
  });

  it("na revisão, a variante com custo ganha o custo médio previsto", async () => {
    await openedInTheWindow("Receber estoque de", "Camiseta");
    type("Quantidade recebida", "5");
    fireEvent.change(screen.getByLabelText(COST_LABEL), {
      target: { value: "20,00" },
    });
    press("Revisar");
    expect(screen.queryByText("Custo médio previsto")).toBeNull();
    await answerReads();
    await screen.findByText("Custo médio previsto");
    expect(
      screen.getByRole("region", { name: "Resumo da revisão" })
    ).toBeTruthy();
  });

  it("a revisão de uma variante sem custo volta à edição, porque não dá para confirmar", async () => {
    await openedInTheWindow("Receber estoque de", "Caneca");
    type("Quantidade recebida", "8");
    fireEvent.change(screen.getByLabelText(COST_LABEL), {
      target: { value: "20,00" },
    });
    press("Revisar");
    await answerReads();
    await waitFor(() => expect(screen.queryByText(COST_BLOCK)).not.toBeNull());
    expect(
      screen.queryByRole("region", { name: "Resumo da revisão" })
    ).toBeNull();
  });

  it.each([
    ["a quantidade", { quantity: 3 }],
    ["a versão", { version: 4 }],
  ])(
    "com outro saldo no servidor (%s), o custo dele não entra no painel",
    async (_label, moved) => {
      const view = await openOffline();
      world.entries = [
        stockEntry(SHIRT, "Camiseta", moved),
        stockEntry(MUG, "Caneca", { movingAverageCost: null, ...moved }),
      ];
      await reconnect(view);
      press(rowButton("Receber estoque de", "Camiseta"));
      type("Quantidade recebida", "5");
      fireEvent.change(screen.getByLabelText(COST_LABEL), {
        target: { value: "20,00" },
      });
      press("Revisar");
      await answerReads();
      await waitFor(() => expect(costOf("Camiseta")).toContain("10,00"));
      expect(screen.queryByText("Custo médio previsto")).toBeNull();
    }
  );

  it("depois da recusa por falta de custo, o saldo relido alinha o painel e ele oferece informá-lo", async () => {
    const view = await openOffline();
    world.entries = [
      stockEntry(MUG, "Caneca", {
        movingAverageCost: null,
        quantity: 3,
        version: 4,
      }),
    ];
    await reconnect(view);
    press(rowButton("Receber estoque de", "Caneca"));
    type("Quantidade recebida", "8");
    fireEvent.change(screen.getByLabelText(COST_LABEL), {
      target: { value: "20,00" },
    });
    press("Revisar");
    await answerReads();
    press("Confirmar recebimento");
    const panel = screen.getByRole("region", { name: "Receber estoque" });
    await within(panel).findByRole("button", {
      name: "Informar custo de Caneca, Variante padrão",
    });
  });

  it("Contar ganha o campo de custo, com o que foi contado", async () => {
    await openedInTheWindow("Contar estoque de", "Caneca");
    type("Quantidade contada", "3");
    expect(screen.queryByLabelText(COST_LABEL)).toBeNull();
    await answerReads();
    expect(await screen.findByLabelText(COST_LABEL)).toBeTruthy();
    expect(typed("Quantidade contada")).toBe("3");
  });

  it("o bloqueio que chega não tira o foco de quem está na busca", async () => {
    await openedInTheWindow("Receber estoque de", "Caneca");
    const searchField = screen.getByLabelText("Buscar no estoque");
    searchField.focus();
    await answerReads();
    await waitFor(() => expect(screen.queryByText(COST_BLOCK)).not.toBeNull());
    expect(document.activeElement).toBe(searchField);
  });
});

describe("a leitura do servidor falha", () => {
  it("o painel e a linha mantida da cópia seguem como sem conexão, e o erro da lista aparece", async () => {
    const view = await openOffline();
    await reconnect(view);
    press(rowButton("Receber estoque de", "Caneca"));
    fireEvent.change(screen.getByLabelText("Quantidade recebida"), {
      target: { value: "8" },
    });
    await failReads();
    await screen.findByText(READ_FAILED);
    expectCostOnlyOnline("Caneca");
    expectReceiveWithoutCostBlock("Caneca");
  });
});

describe("lista lida do servidor desde o início", () => {
  it("mostra o custo, e a variante sem custo oferece informá-lo", async () => {
    render(page());
    await screen.findByText("Caneca");
    expect(costOf("Camiseta")).toContain("10,00");
    expect(costOf("Caneca")).toBe(NO_COST);
    expect(offersCost("Caneca")).toBe(true);
    press(rowButton("Receber estoque de", "Caneca"));
    expect(screen.getByText(COST_BLOCK)).toBeTruthy();
  });
});
