// @vitest-environment happy-dom
import type { InventoryBalanceEntryReadModel } from "@polaris/contracts";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
    filters: { archived: true, attention: "", query: "" },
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

const entry = (
  overrides: Partial<InventoryBalanceEntryReadModel>
): InventoryBalanceEntryReadModel => ({
  isDefaultVariant: false,
  listPrice: null,
  movingAverageCost: "10.000000",
  productId: "11111111-1111-4111-8111-111111111111",
  productName: "Camiseta Polaris",
  productStatus: "active",
  quantity: 5,
  sku: null,
  updatedAt: "2026-10-09T12:00:00.000Z",
  values: [
    { optionName: "color", optionValueName: "Azul" },
    { optionName: "size", optionValueName: "M" },
  ],
  variantId: "variant-1",
  version: 3,
  ...overrides,
});

const pageWith = (entries: InventoryBalanceEntryReadModel[]) => {
  stock.state = stockLoaded(
    initialStockListState(),
    { entries, nextCursor: null },
    "k",
    null
  );
  return render(
    <StaticOrganizationProvider organization={ORGANIZATION}>
      <InventoryPage />
    </StaticOrganizationProvider>
  );
};

beforeEach(() => {
  stock.state = initialStockListState();
});

afterEach(cleanup);

const ZERO_REAIS = /R\$\s*0,00/;

const COST_UNKNOWN_CLASSES = [
  "italic",
  "text-warning",
  "border-dashed",
  "border-b",
  "border-warning/50",
];

const costSpan = () => {
  const value = screen.getByText("Custo médio").nextElementSibling;
  const span = value?.querySelector("span");
  if (!span) {
    throw new Error("o valor do Custo médio não está na linha");
  }
  return span;
};

describe("o Custo médio de uma linha do Estoque", () => {
  it("desconhecido leva itálico, cor de aviso e borda tracejada", () => {
    pageWith([entry({ movingAverageCost: null, quantity: 5 })]);
    const span = costSpan();
    for (const name of COST_UNKNOWN_CLASSES) {
      expect(span.classList.contains(name), name).toBe(true);
    }
  });

  it("conhecido não leva nenhuma das classes do custo desconhecido", () => {
    pageWith([entry({ movingAverageCost: "10.000000" })]);
    const span = costSpan();
    for (const name of COST_UNKNOWN_CLASSES) {
      expect(span.classList.contains(name), name).toBe(false);
    }
  });

  it("desconhecido nunca é escrito como zero", () => {
    pageWith([entry({ movingAverageCost: null, quantity: 5 })]);
    const text = costSpan().textContent ?? "";
    expect(text).toBe("Custo desconhecido");
    expect(text).not.toMatch(ZERO_REAIS);
  });
});
