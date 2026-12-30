// @vitest-environment happy-dom
import type { ProductReadModel } from "@polaris/contracts";
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProductMediaPanel } from "../catalog/product-media-panel";
import { StaticOrganizationProvider } from "../lib/current-organization";
import type { LocalWorkspace } from "../offline/runtime/use-local-workspace";
import {
  currentCustomerLoadFailed,
  customersLoadFailed,
  initialLinkPanelState,
  linkLoadFailed,
} from "./sale-customer-link-model";
import {
  detailLoadErrorMessage,
  historyLoaded,
  historyLoadFailed,
  initialHistoryState,
  moreLoadFailed,
} from "./sale-history-model";
import { VariantSearch } from "./sale-variant-picker";
import { useSaleCatalog } from "./use-sale-catalog";
import { useSaleHistory } from "./use-sale-history";

const reads = vi.hoisted(() => ({
  getVariants: vi.fn(),
  listBalances: vi.fn(),
  localRows: vi.fn(),
  profileList: vi.fn(),
  recentSalesRows: vi.fn(),
  saleList: vi.fn(),
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    inventory: { listBalances: reads.listBalances },
    paymentProfile: { list: reads.profileList },
    product: { getVariants: reads.getVariants },
    sale: { list: reads.saleList },
  },
}));
vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: <T>(read: () => Promise<T>) => read(),
}));
vi.mock("../lib/media-upload", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/media-upload")>()),
  listProductMedia: () => Promise.resolve({ media: [] }),
}));
vi.mock("../lib/media-thumbs-flag", () => ({
  useMediaThumbsEnabled: () => false,
}));
vi.mock("../offline/local-stock-entries", () => ({
  filterLocalStockEntries: () => ({ entries: [], more: false }),
  localStockEntries: (rows: unknown) => rows,
  readLocalCatalog: reads.localRows,
}));

/** What `fetch` and IndexedDB both may throw; only for the server does it mean that the connection failed. */
const noAnswer = () => new TypeError("Failed to fetch");
const serverFault = () =>
  Object.assign(new Error("erro"), {
    code: "INTERNAL_SERVER_ERROR",
    status: 500,
  });

const cut = (subject: string) =>
  `Não foi possível carregar ${subject}: a conexão falhou. Tente novamente.`;
const plain = (subject: string) =>
  `Não foi possível carregar ${subject}. Tente novamente.`;

const FAILURES = [
  { error: noAnswer, name: "sem resposta", text: cut },
  { error: serverFault, name: "com erro 500", text: plain },
];

const device = {
  dataVersion: 0,
  stores: { outbox: {}, writer: { recentSalesRows: reads.recentSalesRows } },
} as unknown as LocalWorkspace;

const ignore = () => undefined;
const KEY = "filtro";

function catalog(local: LocalWorkspace | null = null) {
  return renderHook(() => useSaleCatalog("org", ignore, local));
}

/** The panel and the picker say the failure next to "Tentar novamente", without asking for it in the sentence. */
const onScreen = (sentence: string) =>
  sentence.replace(" Tente novamente.", "");

type LocalSearch = Parameters<typeof VariantSearch>[0]["localSearch"];

function openPicker(localSearch?: LocalSearch) {
  render(
    createElement(VariantSearch, {
      error: undefined,
      id: "line",
      localSearch,
      onPick: ignore,
      organizationId: "org",
    })
  );
  fireEvent.keyDown(screen.getByRole("combobox"), { key: "ArrowDown" });
}

beforeEach(() => {
  for (const read of Object.values(reads)) {
    read.mockReset();
  }
  reads.profileList.mockResolvedValue({ profiles: [] });
});

afterEach(cleanup);

describe.each(FAILURES)("leitura do servidor $name", ({ error, text }) => {
  it("as formas de receber da venda", async () => {
    reads.profileList.mockRejectedValue(error());
    const { result } = catalog();

    await waitFor(() =>
      expect(result.current.profiles).toEqual({
        message: text("as formas de receber"),
        status: "error",
      })
    );
  });

  it("o estoque das linhas, na releitura", async () => {
    reads.listBalances.mockRejectedValue(error());
    const { result } = catalog();

    act(() => result.current.refresh(["v-1"]));

    await waitFor(() =>
      expect(result.current.stock["v-1"]).toEqual({
        message: text("o estoque"),
        status: "error",
      })
    );
  });

  it("o estoque das linhas de um carrinho que voltou", async () => {
    reads.listBalances.mockReturnValueOnce(new Promise(() => undefined));
    const { result } = catalog();
    act(() => result.current.refresh(["v-1"]));
    reads.listBalances.mockRejectedValue(error());

    await act(async () => {
      await result.current.readLines(["v-1"]);
    });

    expect(result.current.stock["v-1"]).toEqual({
      message: text("o estoque"),
      status: "error",
    });
  });

  it("as vendas do Histórico", async () => {
    reads.saleList.mockRejectedValue(error());
    const { result } = renderHook(() => useSaleHistory("org"));

    await waitFor(() =>
      expect(result.current.state.listError).toBe(text("as vendas"))
    );
  });

  it("mais vendas do Histórico", () => {
    const loaded = historyLoaded(
      initialHistoryState(),
      { hasMore: true, sales: [] },
      KEY
    );

    expect(moreLoadFailed(loaded, error()).moreError).toBe(text("mais vendas"));
  });

  it("as vendas, pela função de estado sem origem dita", () => {
    expect(
      historyLoadFailed(initialHistoryState(), error(), KEY).listError
    ).toBe(text("as vendas"));
  });

  it("a venda do Detalhe", () => {
    expect(detailLoadErrorMessage(error())).toBe(text("a venda"));
  });

  it("o vínculo do cliente da venda", () => {
    expect(linkLoadFailed(initialLinkPanelState(), error()).link).toEqual({
      message: text("o cliente da venda"),
      status: "error",
    });
  });

  it("o nome do cliente da venda", () => {
    const state = currentCustomerLoadFailed(
      initialLinkPanelState(),
      "c-1",
      error()
    );

    expect(state.currentCustomer).toEqual({
      customerId: "c-1",
      message: text("o cliente da venda"),
      status: "error",
    });
  });

  it("os clientes para escolher", () => {
    expect(
      customersLoadFailed(initialLinkPanelState(), error()).customers
    ).toEqual({ message: text("os clientes"), status: "error" });
  });

  it("as variantes nas Imagens do produto", async () => {
    reads.getVariants.mockRejectedValue(error());

    const panel = createElement(ProductMediaPanel, {
      organizationId: "o1",
      product: { id: "p1", name: "Camiseta", version: 1 } as ProductReadModel,
    });
    render(
      createElement(StaticOrganizationProvider, {
        children: panel,
        organization: {
          id: "o1",
          name: "Loja",
          role: "owner",
          timezone: "UTC",
        },
      })
    );

    expect(
      await screen.findByText(onScreen(text("as variantes")))
    ).toBeTruthy();
  });
  it("a busca de variantes da Nova venda", async () => {
    reads.listBalances.mockRejectedValue(error());
    openPicker();

    expect(
      await screen.findByText(onScreen(text("as variantes")))
    ).toBeTruthy();
  });
});

describe("leitura da cópia do aparelho que falha com TypeError", () => {
  it("o estoque, na releitura das linhas", async () => {
    reads.localRows.mockRejectedValue(noAnswer());
    const { result } = catalog(device);

    act(() => result.current.refresh(["v-1"]));

    await waitFor(() =>
      expect(result.current.stock["v-1"]).toEqual({
        message: plain("o estoque do aparelho"),
        status: "error",
      })
    );
  });

  it("o estoque das linhas de um carrinho que voltou", async () => {
    reads.listBalances.mockReturnValue(new Promise(() => undefined));
    reads.localRows.mockRejectedValue(noAnswer());
    const { rerender, result } = renderHook(
      ({ local }) => useSaleCatalog("org", ignore, local),
      { initialProps: { local: null as LocalWorkspace | null } }
    );
    act(() => result.current.refresh(["v-1"]));
    rerender({ local: device });

    await act(async () => {
      await result.current.readLines(["v-1"]);
    });

    expect(result.current.stock["v-1"]).toEqual({
      message: plain("o estoque"),
      status: "error",
    });
  });

  it("as vendas guardadas do Histórico", async () => {
    reads.recentSalesRows.mockRejectedValue(noAnswer());
    const { result } = renderHook(() => useSaleHistory("org", device));

    await waitFor(() =>
      expect(result.current.state.listError).toBe(plain("as vendas"))
    );
    expect(reads.saleList).not.toHaveBeenCalled();
  });

  it("a busca de variantes da Nova venda", async () => {
    const localSearch = vi.fn(() => Promise.reject(noAnswer()));
    openPicker(localSearch);

    expect(
      await screen.findByText(onScreen(plain("as variantes")))
    ).toBeTruthy();
    expect(reads.listBalances).not.toHaveBeenCalled();
  });
});
