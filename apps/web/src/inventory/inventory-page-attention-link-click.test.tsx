// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { attentionLinkName } from "./attention-link-name";
import { InventoryPage } from "./inventory-page";
import {
  initialStockListState,
  type StockListState,
  stockAttentionLinks,
  stockLoaded,
} from "./stock-list-model";

const stock = vi.hoisted(() => ({
  links: [] as ReturnType<typeof stockAttentionLinks>,
  setFilters: vi.fn(),
  state: undefined as unknown as StockListState,
}));

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));
vi.mock("../offline/runtime/use-local-workspace", () => ({
  useLocalWorkspace: () => null,
}));
vi.mock("./use-stock-attention", () => ({
  useStockAttention: () => ({ links: stock.links, unavailable: false }),
}));
vi.mock("./use-stock-entry-link", () => ({
  useStockEntryLink: () => ({ status: "none" }),
}));
vi.mock("./use-stock-list", () => ({
  useStockList: (
    _organizationId: string,
    _local: unknown,
    initialFilters: Record<string, unknown>
  ) => ({
    applyBalance: () => undefined,
    filters: {
      archived: false,
      attention: "",
      includeArchived: false,
      query: "",
      stock: "all",
      unknownCost: false,
      ...initialFilters,
    },
    listKey: "k",
    loadMore: () => undefined,
    reload: () => undefined,
    setFilters: stock.setFilters,
    state: stock.state,
  }),
}));

const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "staff",
  timezone: "America/Sao_Paulo",
};

const page = () => (
  <StaticOrganizationProvider organization={ORGANIZATION}>
    <InventoryPage />
  </StaticOrganizationProvider>
);

const ENTRY = {
  isDefaultVariant: false,
  listPrice: null,
  movingAverageCost: "10.000000",
  productId: "11111111-1111-4111-8111-111111111111",
  productName: "Camiseta Polaris",
  productStatus: "active" as const,
  quantity: 5,
  sku: null,
  updatedAt: "2026-10-09T12:00:00.000Z",
  values: [],
  variantId: "variant-1",
  version: 3,
};

const WITHOUT_STOCK_LINK = {
  name: attentionLinkName("1 variante sem saldo"),
};
const UNKNOWN_COST_LINK = { name: attentionLinkName("2 sem custo") };

beforeEach(() => {
  window.history.replaceState(null, "", "/inventory");
  stock.setFilters.mockReset();
  stock.links = stockAttentionLinks({
    unknownCost: { count: 2, more: false },
    withoutStock: { count: 1, more: false },
  });
  stock.state = stockLoaded(
    initialStockListState(),
    { entries: [ENTRY], nextCursor: null },
    "k",
    null
  );
});

afterEach(cleanup);

describe("o toque nos avisos do Estoque (sem saldo, sem custo)", () => {
  it("o toque simples filtra a lista aqui mesmo, sem sair da tela", () => {
    render(page());
    const proceeded = fireEvent.click(
      screen.getByRole("link", WITHOUT_STOCK_LINK)
    );
    expect(proceeded).toBe(false);
    expect(stock.setFilters).toHaveBeenCalledTimes(1);
    expect(stock.setFilters).toHaveBeenCalledWith({
      includeArchived: false,
      query: "",
      stock: "without_stock",
      unknownCost: false,
    });
  });

  it("o aviso de sem custo filtra pelo custo, com busca limpa e sem arquivados", () => {
    render(page());
    fireEvent.click(screen.getByRole("link", UNKNOWN_COST_LINK));
    expect(stock.setFilters).toHaveBeenCalledWith({
      includeArchived: false,
      query: "",
      stock: "all",
      unknownCost: true,
    });
  });

  it.each([
    ["botão do meio", { button: 1 }],
    ["Ctrl", { ctrlKey: true }],
    ["Cmd", { metaKey: true }],
    ["Shift", { shiftKey: true }],
    ["Alt", { altKey: true }],
  ])(
    "com %s o toque é do navegador (nova aba ou janela): a lista não muda",
    (_name, init) => {
      render(page());
      const proceeded = fireEvent.click(
        screen.getByRole("link", WITHOUT_STOCK_LINK),
        init
      );
      expect(proceeded).toBe(true);
      expect(stock.setFilters).not.toHaveBeenCalled();
    }
  );
});
