// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { attentionLinkName } from "./attention-link-name";
import { InventoryPage } from "./inventory-page";
import {
  initialStockListState,
  type StockAttentionLink,
  stockLoaded,
} from "./stock-list-model";

const stock = vi.hoisted(() => ({
  attentionArgs: [] as unknown[][],
  links: [] as StockAttentionLink[],
  setFilters: vi.fn(),
  threshold: { lowStockThreshold: null, read: false, settled: true } as {
    lowStockThreshold: number | null;
    read: boolean;
    settled: boolean;
  },
}));

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));
vi.mock("../offline/runtime/use-local-workspace", () => ({
  useLocalWorkspace: () => ({ online: true }),
}));
vi.mock("./use-stock-attention", () => ({
  useStockAttention: (...args: unknown[]) => {
    stock.attentionArgs.push(args);
    return { links: stock.links, unavailable: false };
  },
}));
vi.mock("./use-stock-entry-link", () => ({
  useStockEntryLink: () => ({ status: "none" }),
}));
vi.mock("./use-stock-threshold", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./use-stock-threshold")>()),
  useStockThreshold: () => stock.threshold,
}));
vi.mock("./use-stock-list", () => ({
  useStockList: (
    _organizationId: string,
    _local: unknown,
    initialFilters: Record<string, unknown>
  ) => ({
    applyBalance: () => undefined,
    filters: {
      includeArchived: true,
      query: "camiseta",
      stock: "all",
      unknownCost: false,
      ...initialFilters,
    },
    listKey: "k",
    loadMore: () => undefined,
    reload: () => undefined,
    setFilters: stock.setFilters,
    state: stockLoaded(
      initialStockListState(),
      {
        entries: [
          {
            isDefaultVariant: false,
            listPrice: null,
            movingAverageCost: "10.000000",
            productId: "11111111-1111-4111-8111-111111111111",
            productName: "Camiseta",
            productStatus: "active",
            quantity: 2,
            sku: null,
            updatedAt: "2026-10-09T12:00:00.000Z",
            values: [],
            variantId: "variant-1",
            version: 3,
          },
        ],
        nextCursor: null,
      },
      "k",
      null
    ),
  }),
}));

const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "staff",
  timezone: "America/Sao_Paulo",
};

const WITHOUT_STOCK: StockAttentionLink = {
  href: "/inventory?filtro=sem-saldo",
  id: "without-stock",
  text: "1 variante sem saldo",
};
const LOW_STOCK: StockAttentionLink = {
  href: "/inventory?filtro=saldo-baixo",
  id: "low-stock",
  text: "3 com saldo baixo",
};

const page = () => (
  <StaticOrganizationProvider organization={ORGANIZATION}>
    <InventoryPage />
  </StaticOrganizationProvider>
);

beforeEach(() => {
  stock.attentionArgs = [];
  stock.links = [WITHOUT_STOCK, LOW_STOCK];
  stock.setFilters.mockReset();
  stock.threshold = { lowStockThreshold: 3, read: true, settled: true };
  window.history.replaceState(null, "", "/inventory");
});

afterEach(cleanup);

describe("o link de saldo baixo da faixa do Estoque", () => {
  it("tem o endereço da lista Baixo", () => {
    render(page());
    expect(
      screen
        .getByRole("link", { name: attentionLinkName(LOW_STOCK.text) })
        .getAttribute("href")
    ).toBe("/inventory?filtro=saldo-baixo");
  });

  it("o toque aplica o filtro Baixo sem sair da tela, sobre produtos ativos e sem busca", () => {
    render(page());
    const click = fireEvent.click(
      screen.getByRole("link", { name: attentionLinkName(LOW_STOCK.text) })
    );
    expect(click).toBe(false);
    expect(stock.setFilters).toHaveBeenCalledTimes(1);
    expect(stock.setFilters).toHaveBeenCalledWith({
      includeArchived: false,
      query: "",
      stock: "low",
      unknownCost: false,
    });
    expect(window.location.pathname + window.location.search).toBe(
      "/inventory"
    );
  });

  it("a tela só pede a leitura do baixo com o aviso ligado", () => {
    render(page());
    expect(stock.attentionArgs.at(-1)?.[3]).toBe(3);
    cleanup();
    stock.attentionArgs = [];
    stock.threshold = { lowStockThreshold: null, read: true, settled: true };
    stock.links = [WITHOUT_STOCK];
    render(page());
    expect(stock.attentionArgs.at(-1)?.[3]).toBe(null);
  });

  it("o link de sem saldo segue aplicando o filtro dele", () => {
    render(page());
    fireEvent.click(
      screen.getByRole("link", { name: attentionLinkName(WITHOUT_STOCK.text) })
    );
    expect(stock.setFilters).toHaveBeenCalledWith({
      includeArchived: false,
      query: "",
      stock: "without_stock",
      unknownCost: false,
    });
  });
});
