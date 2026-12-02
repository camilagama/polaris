// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { InventoryPage } from "./inventory-page";
import {
  initialStockListState,
  type StockListState,
  stockLoaded,
  stockLoadFailed,
} from "./stock-list-model";

const stock = vi.hoisted(() => ({
  state: undefined as unknown as StockListState,
  unavailable: false,
}));

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));
vi.mock("../offline/runtime/use-local-workspace", () => ({
  useLocalWorkspace: () => null,
}));
vi.mock("./use-stock-attention", () => ({
  useStockAttention: () => ({ links: [], unavailable: stock.unavailable }),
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

const page = () => (
  <StaticOrganizationProvider organization={ORGANIZATION}>
    <InventoryPage />
  </StaticOrganizationProvider>
);

const SEARCH = { name: "Buscar no estoque" };
const FILTER = { name: "Filtrar estoque" };
const UNAVAILABLE_NOTICE = /Avisos do estoque indisponíveis/;

beforeEach(() => {
  stock.unavailable = false;
});

afterEach(cleanup);

describe("busca e filtro do Estoque conforme o estado da lista", () => {
  it("sem nenhuma variante, a tela é só o título e o estado vazio: nem busca nem Filtrar", () => {
    stock.state = stockLoaded(
      initialStockListState(),
      { entries: [], nextCursor: null },
      "k",
      null
    );
    render(page());
    expect(screen.queryByRole("searchbox", SEARCH)).toBeNull();
    expect(screen.queryByRole("search", FILTER)).toBeNull();
    expect(screen.queryByRole("button", { name: "Filtrar" })).toBeNull();
  });

  it("com a lista que falhou, a busca e o Filtrar ficam desligados e só o alerta fala do erro", () => {
    stock.unavailable = true;
    stock.state = stockLoadFailed(initialStockListState(), new Error("x"), "k");
    render(page());
    expect(screen.getByRole("searchbox", SEARCH)).toHaveProperty(
      "disabled",
      true
    );
    expect(screen.getByRole("button", { name: "Filtrar" })).toHaveProperty(
      "disabled",
      true
    );
    expect(screen.queryByText(UNAVAILABLE_NOTICE)).toBeNull();
    expect(screen.getAllByRole("alert")).toHaveLength(1);
  });
});
