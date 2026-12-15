// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { STOCK_QUERY_MAX } from "../catalog/products-link-model";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { InventoryPage } from "./inventory-page";
import {
  initialStockListState,
  type StockListState,
  stockLoaded,
} from "./stock-list-model";

const stock = vi.hoisted(() => ({
  query: "",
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
    filters: { archived: false, attention: "", query: stock.query },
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

afterEach(cleanup);

describe("o campo Buscar no estoque", () => {
  it("aceita no máximo os 100 caracteres que a busca usa", () => {
    stock.query = "";
    stock.state = stockLoaded(
      initialStockListState(),
      { entries: [], nextCursor: null },
      "k",
      null
    );
    render(
      <StaticOrganizationProvider organization={ORGANIZATION}>
        <InventoryPage />
      </StaticOrganizationProvider>
    );
    const field = screen.getByRole("searchbox", { name: "Buscar no estoque" });
    expect(STOCK_QUERY_MAX).toBe(100);
    expect(field.getAttribute("maxlength")).toBe(String(STOCK_QUERY_MAX));
  });
});
