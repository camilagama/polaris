// @vitest-environment happy-dom
import type { InventoryBalanceEntryReadModel } from "@polaris/contracts";
import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { REGISTRY_LIST_WIDTH } from "../catalog/screen-parts";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { InventoryPage } from "./inventory-page";
import {
  initialStockListState,
  type StockListState,
  stockLoaded,
} from "./stock-list-model";

const stock = vi.hoisted(() => ({
  state: undefined as unknown as StockListState,
}));

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));
vi.mock("../offline/runtime/use-local-workspace", () => ({
  useLocalWorkspace: () => null,
}));
vi.mock("./use-stock-attention", () => ({
  useStockAttention: () => ({ links: [], unavailable: false }),
}));
vi.mock("./use-stock-entry-link", () => ({
  useStockEntryLink: () => ({ status: "none" }),
}));
vi.mock("./use-stock-list", () => ({
  useStockList: () => ({
    applyBalance: () => undefined,
    filters: { archived: false, attention: "", query: "" },
    listKey: "k",
    loadMore: () => undefined,
    reload: () => undefined,
    setFilters: () => undefined,
    state: stock.state,
  }),
}));

const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "staff",
  timezone: "America/Sao_Paulo",
};

const entry: InventoryBalanceEntryReadModel = {
  isDefaultVariant: false,
  listPrice: null,
  movingAverageCost: "10.000000",
  productId: "11111111-1111-4111-8111-111111111111",
  productName: "Camiseta Polaris",
  productStatus: "active",
  quantity: 5,
  sku: null,
  updatedAt: "2026-10-09T12:00:00.000Z",
  values: [{ optionName: "color", optionValueName: "Azul" }],
  variantId: "variant-1",
  version: 3,
};

const renderPage = () =>
  render(
    <StaticOrganizationProvider organization={ORGANIZATION}>
      <InventoryPage />
    </StaticOrganizationProvider>
  );

beforeEach(() => {
  stock.state = initialStockListState();
});

afterEach(cleanup);

describe("a moldura da lista do Estoque", () => {
  it("tem a largura de lista de cadastro com a lista lida", () => {
    stock.state = stockLoaded(
      initialStockListState(),
      { entries: [entry], nextCursor: null },
      "k",
      null
    );
    const { container } = renderPage();
    const frames = container.querySelectorAll("[data-list-block]");
    expect(frames).toHaveLength(1);
    expect(frames[0]?.classList.contains(REGISTRY_LIST_WIDTH)).toBe(true);
  });

  it("guarda a mesma largura enquanto a lista carrega", () => {
    const { container } = renderPage();
    const frames = container.querySelectorAll("[data-list-block]");
    expect(frames).toHaveLength(1);
    expect(frames[0]?.classList.contains(REGISTRY_LIST_WIDTH)).toBe(true);
  });
});
