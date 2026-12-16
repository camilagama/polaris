// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { InventoryPage } from "./inventory-page";
import {
  initialStockListState,
  type StockListState,
  stockLoaded,
  stockMoreFailed,
  stockMoreLoaded,
  stockMoreStarted,
} from "./stock-list-model";

const stock = vi.hoisted(() => ({
  loadMore: vi.fn(),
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
  useStockList: (
    _organizationId: string,
    _local: unknown,
    initialFilters: Record<string, unknown>
  ) => ({
    applyBalance: () => undefined,
    filters: { archived: false, attention: "", query: "", ...initialFilters },
    listKey: "k",
    loadMore: stock.loadMore,
    reload: () => Promise.resolve(true),
    setFilters: () => undefined,
    state: stock.state,
  }),
}));

const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};

const entry = (n: number) => ({
  isDefaultVariant: false,
  listPrice: null,
  movingAverageCost: "10.000000",
  productId: `11111111-1111-4111-8111-${String(n).padStart(12, "0")}`,
  productName: `Camiseta ${n}`,
  productStatus: "active" as const,
  quantity: 5,
  sku: null,
  updatedAt: "2026-10-09T12:00:00.000Z",
  values: [],
  variantId: `variant-${n}`,
  version: 3,
});

const FIRST_PAGE = [entry(1), entry(2)];
const NEXT_PAGE = [entry(3), entry(4)];

const page = () => (
  <StaticOrganizationProvider organization={ORGANIZATION}>
    <InventoryPage />
  </StaticOrganizationProvider>
);

const firstPage = () =>
  stockLoaded(
    initialStockListState(),
    { entries: FIRST_PAGE, nextCursor: "c" },
    "k",
    null
  );

const MORE = { name: "Carregar mais" };
const LOADING = { name: "Carregando…" };

function focusOn(element: HTMLElement) {
  element.focus();
  fireEvent.focus(element);
}

function firstControlOfRow(variantId: string) {
  const row = document.querySelector(`[data-stock-row="${variantId}"]`);
  const control = row?.querySelector<HTMLElement>(
    "a[href], button:not(:disabled)"
  );
  if (!control) {
    throw new Error(`no control in the row ${variantId}`);
  }
  return control;
}

beforeEach(() => {
  stock.loadMore.mockReset();
  stock.state = firstPage();
});

afterEach(cleanup);

describe("Carregar mais do Estoque, o foco", () => {
  it("durante a leitura o botão segue com o foco, aria-disabled, e o segundo toque não pede outra página", () => {
    const { rerender } = render(page());
    const button = screen.getByRole("button", MORE);
    focusOn(button);
    fireEvent.click(button);
    expect(stock.loadMore).toHaveBeenCalledTimes(1);

    stock.state = stockMoreStarted(firstPage(), "k");
    rerender(page());

    const loading = screen.getByRole("button", LOADING);
    expect(loading).toBe(button);
    expect(document.activeElement).toBe(button);
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect((button as HTMLButtonElement).disabled).toBe(false);

    fireEvent.click(button);
    expect(stock.loadMore).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["na página do meio", "c2"],
    ["na última página", null],
  ])(
    "%s, o foco vai ao primeiro controle da primeira linha nova",
    (_name, cursor) => {
      const { rerender } = render(page());
      const button = screen.getByRole("button", MORE);
      focusOn(button);
      stock.state = stockMoreStarted(firstPage(), "k");
      rerender(page());

      stock.state = stockMoreLoaded(stock.state, {
        entries: NEXT_PAGE,
        nextCursor: cursor,
      });
      rerender(page());

      expect(document.activeElement).toBe(firstControlOfRow("variant-3"));
      expect(document.activeElement).not.toBe(firstControlOfRow("variant-4"));
    }
  );

  it("quem levou o foco à busca durante a leitura fica nela", () => {
    const { rerender } = render(page());
    focusOn(screen.getByRole("button", MORE));
    stock.state = stockMoreStarted(firstPage(), "k");
    rerender(page());

    const search = screen.getByRole("searchbox", { name: "Buscar no estoque" });
    focusOn(search);
    stock.state = stockMoreLoaded(stock.state, {
      entries: NEXT_PAGE,
      nextCursor: "c2",
    });
    rerender(page());

    expect(document.activeElement).toBe(search);
  });

  it("se a leitura falha, o foco fica no botão, que volta a Carregar mais", () => {
    const { rerender } = render(page());
    const button = screen.getByRole("button", MORE);
    focusOn(button);
    stock.state = stockMoreStarted(firstPage(), "k");
    rerender(page());

    stock.state = stockMoreFailed(stock.state, new Error("x"));
    rerender(page());

    expect(screen.getByRole("button", MORE)).toBe(button);
    expect(document.activeElement).toBe(button);
    expect(button.hasAttribute("aria-disabled")).toBe(false);
  });

  it("a página nova sem linha tira o botão e o foco vai ao título", () => {
    const { rerender } = render(page());
    focusOn(screen.getByRole("button", MORE));
    stock.state = stockMoreStarted(firstPage(), "k");
    rerender(page());

    stock.state = stockMoreLoaded(stock.state, {
      entries: [],
      nextCursor: null,
    });
    rerender(page());

    expect(screen.queryByRole("button", MORE)).toBeNull();
    expect(document.activeElement).toBe(
      screen.getByRole("heading", { name: "Estoque" })
    );
  });
});
