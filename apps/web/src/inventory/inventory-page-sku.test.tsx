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

const VARIANT_START = /^Azul \/ M/;

const variantLine = () => {
  const line = screen.getByText(VARIANT_START);
  expect(line.tagName).toBe("P");
  return line;
};

describe("o SKU na linha da variante do Estoque", () => {
  it("põe em mono só o código, e a palavra SKU e o nome da variante ficam em Geist", () => {
    pageWith([entry({ sku: "CAM-AZ-01" })]);
    const line = variantLine();
    const mono = line.querySelectorAll(".font-mono");
    expect(mono).toHaveLength(1);
    expect(mono[0]?.textContent).toBe("CAM-AZ-01");
    expect(line.textContent).toBe("Azul / M · SKU CAM-AZ-01");
    expect(line.classList.contains("font-mono")).toBe(false);
  });

  it("guarda a palavra SKU e o código numa caixa só, que desce inteira em vez de quebrar no hífen", () => {
    pageWith([entry({ sku: "CAN-BR-04" })]);
    const code = variantLine().querySelector(".font-mono");
    const box = code?.parentElement;
    expect(box?.tagName).toBe("SPAN");
    expect(box?.textContent).toBe("SKU CAN-BR-04");
    expect(box?.classList.contains("inline-block")).toBe(true);
    expect(box?.classList.contains("max-w-full")).toBe(true);
  });

  it("sem SKU não escreve a palavra nem usa mono na linha da variante", () => {
    pageWith([entry({ sku: null })]);
    const line = variantLine();
    expect(line.querySelector(".font-mono")).toBeNull();
    expect(line.textContent).toBe("Azul / M");
  });
});
