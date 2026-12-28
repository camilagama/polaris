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

/** The page with its own hooks and panel: only the server, the device and the connection are stood in for. */
const world = vi.hoisted(() => ({
  /** The reads by id the server received. */
  byId: [] as string[],
  entries: [] as InventoryBalanceEntryReadModel[],
  /** While true, a server read waits for the test to answer or fail it. */
  holding: false,
  /** Variants the server leaves for a later page: only a read by id brings them. */
  laterPage: new Set<string>(),
  pending: [] as { answer: () => void; byId: boolean; fail: () => void }[],
  workspace: null as unknown,
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    inventory: {
      listBalances: (input: {
        organizationId: string;
        query?: string;
        variantIds?: string[];
      }) => {
        const { variantIds } = input;
        if (variantIds) {
          world.byId.push(...variantIds);
        }
        const page = {
          entries: world.entries.filter(
            (entry) =>
              input.organizationId === "0199c2d0-0000-7000-8000-00000000a001" &&
              (variantIds
                ? variantIds.includes(entry.variantId)
                : !world.laterPage.has(entry.variantId)) &&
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
            byId: variantIds !== undefined,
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

// a busy machine takes longer than the defaults to draw the whole page
configure({ asyncUtilTimeout: 10_000 });
vi.setConfig({ testTimeout: 30_000 });

const organization = (id: string) => ({
  id,
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
});
const STORE = "0199c2d0-0000-7000-8000-00000000a001";
const OTHER_STORE = "0199c2d0-0000-7000-8000-00000000a002";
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
const ON_DEVICE = /Saldo do aparelho: 5 · custo médio só com conexão/;
const FROM_SERVER = /Saldo atual: 5 · custo médio R\$\s10,00/;
const READ_FAILED = /Não foi possível carregar o estoque/;
const DEVICE_NOTICE = /Saldo do aparelho\. Receber, contar/;

beforeEach(() => {
  vi.useFakeTimers({
    now: new Date("2026-11-04T01:30:00.000Z"),
    toFake: ["Date"],
  });
  world.entries = [stockEntry(SHIRT, "Camiseta"), stockEntry(MUG, "Caneca")];
  world.holding = false;
  world.laterPage = new Set();
  world.pending = [];
  world.byId = [];
  world.workspace = null;
  window.history.replaceState(null, "", `/inventory?entrada=${SHIRT}&de=venda`);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  localStorage.clear();
  window.history.replaceState(null, "", "/");
});

const page = (storeId = STORE) => (
  // keyed as the app's shell keys the screens: another store mounts them again
  <StaticOrganizationProvider
    key={storeId}
    organization={organization(storeId)}
  >
    <main id="conteudo" tabIndex={-1}>
      <InventoryPage />
    </main>
  </StaticOrganizationProvider>
);

const panel = () =>
  screen.queryByRole("region", { name: "Receber estoque" })?.textContent ??
  null;
const quantity = () =>
  screen.getByLabelText<HTMLInputElement>("Quantidade recebida");
const cost = () => screen.getByLabelText<HTMLInputElement>(COST_LABEL);

/** The link's panel over the device's copy, with no connection. */
async function openLinkOffline() {
  world.workspace = device();
  const view = render(page());
  await waitFor(() => expect(panel()).toMatch(ON_DEVICE));
  return view;
}

/** The connection is back and the server has not answered yet. */
async function reconnect(view: ReturnType<typeof render>) {
  world.holding = true;
  world.workspace = null;
  view.rerender(page());
  await waitFor(() => expect(world.pending.length).toBeGreaterThan(0));
}

const settle = (how: "answer" | "fail") =>
  act(async () => {
    for (const read of world.pending.splice(0)) {
      read[how]();
    }
    // the answer goes through a chain of promises before it reaches the page
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

/** The list leaves the link's variant for a later page, so the panel asks for it by id. */
async function reconnectWithLaterPage(view: ReturnType<typeof render>) {
  world.laterPage = new Set([SHIRT]);
  world.byId = [];
  await reconnect(view);
  await settle("answer");
  await waitFor(() =>
    expect(world.pending.some((read) => read.byId)).toBe(true)
  );
}

/** A search reads the list again; the variant of the link is not in the answer. */
async function searchAgain() {
  fireEvent.change(screen.getByLabelText("Buscar no estoque"), {
    target: { value: "Can" },
  });
  await waitFor(() => expect(world.pending.length).toBeGreaterThan(0));
  await settle("answer");
}

function typeAndFocusCost() {
  fireEvent.change(quantity(), { target: { value: "8" } });
  fireEvent.change(cost(), { target: { value: "20,00" } });
  cost().focus();
}

function expectTypedAndFocusKept() {
  expect(quantity().value).toBe("8");
  expect(cost().value).toBe("20,00");
  expect(document.activeElement).toBe(cost());
}

describe("o painel do link da venda aberto sem conexão", () => {
  it("com a linha na lista, recebe o custo do servidor e guarda o digitado e o foco, sem ler por id", async () => {
    const view = await openLinkOffline();
    typeAndFocusCost();
    world.byId = [];
    await reconnect(view);
    expect(panel()).toMatch(ON_DEVICE);
    await settle("answer");
    await waitFor(() => expect(panel()).toMatch(FROM_SERVER));
    expectTypedAndFocusKept();
    expect(world.byId).toEqual([]);
  });

  it("com a variante fora das linhas da lista, lê só ela pelo id, uma vez", async () => {
    const view = await openLinkOffline();
    typeAndFocusCost();
    await reconnectWithLaterPage(view);
    expect(panel()).toMatch(ON_DEVICE);
    await settle("answer");
    await waitFor(() => expect(panel()).toMatch(FROM_SERVER));
    expectTypedAndFocusKept();
    await searchAgain();
    expect(world.byId).toEqual([SHIRT]);
  });

  it.each([
    ["a quantidade", { quantity: 3 }, false],
    ["a versão", { version: 4 }, false],
    ["a quantidade", { quantity: 3 }, true],
    ["a versão", { version: 4 }, true],
  ])(
    "com outro saldo no servidor (%s %o, fora da lista: %s), nada muda",
    async (_label, moved, later) => {
      const view = await openLinkOffline();
      typeAndFocusCost();
      const before = panel();
      world.entries = [stockEntry(SHIRT, "Camiseta", moved)];
      if (later) {
        await reconnectWithLaterPage(view);
      } else {
        await reconnect(view);
      }
      await settle("answer");
      expect(panel()).toBe(before);
      expectTypedAndFocusKept();
    }
  );

  it("com a leitura da lista falhando, o painel fica como estava", async () => {
    const view = await openLinkOffline();
    typeAndFocusCost();
    const before = panel();
    world.byId = [];
    await reconnect(view);
    await settle("fail");
    await screen.findByText(READ_FAILED);
    expect(panel()).toBe(before);
    expectTypedAndFocusKept();
    expect(world.byId).toEqual([]);
  });

  it("com a leitura por id falhando, fica como estava e só lê de novo na próxima volta da conexão", async () => {
    const view = await openLinkOffline();
    typeAndFocusCost();
    const before = panel();
    await reconnectWithLaterPage(view);
    await settle("fail");
    expect(panel()).toBe(before);
    expectTypedAndFocusKept();
    await searchAgain();
    expect(world.byId).toEqual([SHIRT]);

    world.holding = false;
    world.workspace = device();
    view.rerender(page());
    // the search now leaves the variant out of the device's rows too
    await waitFor(() => expect(screen.queryByText("Camiseta")).toBeNull());
    await reconnect(view);
    await settle("answer");
    await waitFor(() => expect(world.byId).toEqual([SHIRT, SHIRT]));
    await settle("answer");
    await waitFor(() => expect(panel()).toMatch(FROM_SERVER));
    expectTypedAndFocusKept();
  });

  it("fechado antes de a lista responder, a resposta não o reabre", async () => {
    const view = await openLinkOffline();
    world.byId = [];
    await reconnect(view);
    fireEvent.click(screen.getByRole("button", { name: "Fechar" }));
    await settle("answer");
    expect(panel()).toBeNull();
    expect(world.byId).toEqual([]);
  });

  it("fechado antes de a leitura por id responder, a resposta não o reabre", async () => {
    const view = await openLinkOffline();
    await reconnectWithLaterPage(view);
    fireEvent.click(screen.getByRole("button", { name: "Fechar" }));
    await settle("answer");
    expect(panel()).toBeNull();
  });

  it("com a loja trocada antes de a leitura por id responder, a resposta não reabre o painel", async () => {
    const view = await openLinkOffline();
    await reconnectWithLaterPage(view);
    view.rerender(page(OTHER_STORE));
    await settle("answer");
    expect(panel()).toBeNull();
  });
});

describe("o painel do link da venda aberto com conexão", () => {
  async function openLinkOnline() {
    const view = render(page());
    await waitFor(() => expect(panel()).toMatch(FROM_SERVER));
    return view;
  }

  it.each([
    ["na lista", false],
    ["fora das linhas da lista", true],
  ])(
    "com a variante %s, só há a leitura do link, mesmo depois de a conexão cair e voltar",
    async (_label, later) => {
      world.laterPage = new Set(later ? [SHIRT] : []);
      const view = await openLinkOnline();
      expect(world.byId).toEqual([SHIRT]);
      world.workspace = device();
      view.rerender(page());
      await screen.findByText(DEVICE_NOTICE);
      await reconnect(view);
      await settle("answer");
      expect(world.byId).toEqual([SHIRT]);
      expect(panel()).toMatch(FROM_SERVER);
    }
  );
});
