// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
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

  it("com a lista que falhou, a busca e o Filtrar ficam aria-disabled lendo o alerta, e só ele fala do erro", () => {
    stock.unavailable = true;
    stock.state = stockLoadFailed(initialStockListState(), new Error("x"), "k");
    render(page());
    const search = screen.getByRole("searchbox", SEARCH) as HTMLInputElement;
    const filter = screen.getByRole("button", { name: "Filtrar" });
    const reason = screen.getByRole("alert").querySelector("span[id]");
    expect(search.disabled).toBe(false);
    expect(search.readOnly).toBe(true);
    expect(search.getAttribute("aria-disabled")).toBe("true");
    expect(search.getAttribute("aria-describedby")?.split(" ")).toContain(
      reason?.id
    );
    expect(reason?.textContent).toBe("Não foi possível carregar o estoque.");
    expect(filter).toHaveProperty("disabled", false);
    expect(filter.getAttribute("aria-disabled")).toBe("true");
    expect(filter.getAttribute("aria-describedby")).toBe(reason?.id);
    expect(screen.queryByText(UNAVAILABLE_NOTICE)).toBeNull();
    expect(screen.getAllByRole("alert")).toHaveLength(1);
  });

  it("com a lista que falhou, o Filtrar fica na ordem do Tab e não abre o menu", () => {
    stock.state = stockLoadFailed(initialStockListState(), new Error("x"), "k");
    render(page());
    const filter = screen.getByRole("button", { name: "Filtrar" });
    filter.focus();
    expect(document.activeElement).toBe(filter);
    expect(filter.getAttribute("tabindex")).not.toBe("-1");
    fireEvent.click(filter);
    fireEvent.keyDown(filter, { key: "Enter" });
    fireEvent.keyDown(filter, { key: "ArrowDown" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(filter.getAttribute("aria-expanded")).not.toBe("true");
  });

  it("com a lista lida, a busca e o Filtrar são controles comuns", () => {
    stock.state = stockLoaded(
      initialStockListState(),
      { entries: [ENTRY], nextCursor: null },
      "k",
      null
    );
    render(page());
    const search = screen.getByRole("searchbox", SEARCH) as HTMLInputElement;
    const filter = screen.getByRole("button", { name: "Filtrar" });
    expect(search.readOnly).toBe(false);
    expect(search.hasAttribute("aria-disabled")).toBe(false);
    expect(filter.hasAttribute("aria-disabled")).toBe(false);
    expect(filter.hasAttribute("aria-describedby")).toBe(false);
  });
});
