// @vitest-environment happy-dom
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
  filters: {} as Record<string, unknown>,
  initial: undefined as unknown as Record<string, unknown>,
  localLimit: undefined as unknown,
  setFilters: vi.fn(),
  state: undefined as unknown as StockListState,
  threshold: { lowStockThreshold: null, read: false, settled: true } as {
    lowStockThreshold: number | null;
    read: boolean;
    settled: boolean;
  },
  workspace: null as { online: boolean } | null,
}));

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));
vi.mock("../offline/runtime/use-local-workspace", () => ({
  useLocalWorkspace: () => stock.workspace,
}));
vi.mock("./use-stock-attention", () => ({
  useStockAttention: () => ({ links: [], unavailable: false }),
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
    initialFilters: Record<string, unknown>,
    localLowStockThreshold: unknown
  ) => {
    stock.initial = initialFilters;
    stock.localLimit = localLowStockThreshold;
    return {
      applyBalance: () => undefined,
      filters: {
        includeArchived: false,
        query: "",
        stock: "all",
        unknownCost: false,
        ...initialFilters,
        ...stock.filters,
      },
      listKey: "k",
      loadMore: () => undefined,
      reload: () => undefined,
      setFilters: stock.setFilters,
      state: stock.state,
    };
  },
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

const entry = (n: number, quantity: number) => ({
  isDefaultVariant: false,
  listPrice: null,
  movingAverageCost: "10.000000",
  productId: "11111111-1111-4111-8111-111111111111",
  productName: `Produto ${n}`,
  productStatus: "active" as const,
  quantity,
  sku: null,
  updatedAt: "2026-10-09T12:00:00.000Z",
  values: [],
  variantId: `variant-${n}`,
  version: 3,
});

const ready = (quantities: number[]) =>
  stockLoaded(
    initialStockListState(),
    {
      entries: quantities.map((quantity, index) => entry(index + 1, quantity)),
      nextCursor: null,
    },
    "k",
    null
  );

const SALDO_THEN_BAIXO = /Saldo.*2.*Baixo/;
const LINK_VALUE = /saldo-baixo/;

const row = (n: number) => screen.getByText(`Produto ${n}`).closest("li");

const setSearch = (search: string) =>
  window.history.replaceState(null, "", `/inventory${search}`);

beforeEach(() => {
  stock.filters = {};
  stock.localLimit = undefined;
  stock.workspace = null;
  stock.setFilters.mockReset();
  stock.threshold = { lowStockThreshold: null, read: false, settled: true };
  setSearch("");
});

afterEach(() => {
  cleanup();
  setSearch("");
});

describe("o selo Baixo na linha do Estoque", () => {
  it("com o limite 3: o saldo 1 e o 3 dizem Baixo, o 4 não, e o 0 diz só Sem saldo", () => {
    stock.threshold = { lowStockThreshold: 3, read: true, settled: true };
    stock.state = ready([1, 3, 4, 0]);
    render(page());
    expect(row(1)?.textContent).toContain("Baixo");
    expect(row(2)?.textContent).toContain("Baixo");
    expect(row(3)?.textContent).not.toContain("Baixo");
    expect(row(4)?.textContent).toContain("Sem saldo");
    expect(row(4)?.textContent).not.toContain("Baixo");
    expect(screen.getAllByText("Baixo")).toHaveLength(2);
  });

  it("o selo é texto na árvore de acessibilidade, não só cor, ao lado do saldo (AC-CF4-5)", () => {
    stock.threshold = { lowStockThreshold: 3, read: true, settled: true };
    stock.state = ready([2]);
    render(page());
    const badge = screen.getByText("Baixo");
    expect(badge.getAttribute("aria-hidden")).toBeNull();
    expect(badge.closest("[aria-hidden=true]")).toBeNull();
    expect(row(1)?.querySelector("dl")?.textContent).toMatch(SALDO_THEN_BAIXO);
  });

  it("aviso desligado ou ainda não lido: nenhum selo (AC-CF4-1)", () => {
    stock.state = ready([1, 3, 0]);
    render(page());
    expect(screen.queryByText("Baixo")).toBeNull();
    expect(screen.getByText("Sem saldo")).toBeTruthy();
  });
});

describe("o filtro Baixo na barra do Estoque", () => {
  it("a barra entende Baixo: a pílula do filtro diz o saldo escolhido", () => {
    stock.threshold = { lowStockThreshold: 3, read: true, settled: true };
    stock.filters = { stock: "low" };
    stock.state = ready([1]);
    render(page());
    expect(
      screen.getByRole("button", { name: "Saldo: Baixo, editar" })
    ).toBeTruthy();
  });

  it("a contagem do texto da lista é a das variantes filtradas", () => {
    stock.threshold = { lowStockThreshold: 3, read: true, settled: true };
    stock.filters = { stock: "low" };
    stock.state = ready([1, 2]);
    render(page());
    expect(screen.getByText("2 variantes")).toBeTruthy();
  });

  it("o filtro Baixo sem resultado diz que nenhuma variante está baixa", () => {
    stock.threshold = { lowStockThreshold: 3, read: true, settled: true };
    stock.filters = { stock: "low" };
    stock.state = ready([]);
    render(page());
    expect(screen.getByText("Nenhuma variante com saldo baixo.")).toBeTruthy();
  });
});

describe("o limite que a lista do aparelho recebe", () => {
  it("sem conexão, a lista local recebe o limite lido no aparelho (AC-CF4-4)", () => {
    stock.workspace = { online: false };
    stock.threshold = { lowStockThreshold: 3, read: true, settled: true };
    stock.state = ready([1]);
    render(page());
    expect(stock.localLimit).toBe(3);
  });

  it("com conexão, a lista vem do servidor e não recebe limite local", () => {
    stock.workspace = { online: true };
    stock.threshold = { lowStockThreshold: 3, read: true, settled: true };
    stock.state = ready([1]);
    render(page());
    expect(stock.localLimit).toBeNull();
  });
});

describe("/inventory?filtro=saldo-baixo", () => {
  it("com o aviso ligado abre a lista já filtrada em Baixo", () => {
    setSearch("?filtro=saldo-baixo");
    stock.threshold = { lowStockThreshold: 3, read: true, settled: true };
    stock.state = ready([1]);
    render(page());
    expect(stock.initial).toMatchObject({ stock: "low" });
    expect(stock.setFilters).not.toHaveBeenCalled();
  });

  it("com o aviso desligado mostra a tela sem filtro e o valor não aparece", () => {
    setSearch("?filtro=saldo-baixo");
    stock.threshold = { lowStockThreshold: null, read: true, settled: true };
    stock.state = ready([1]);
    render(page());
    expect(stock.initial).toMatchObject({ stock: "all" });
    expect(screen.queryByText(LINK_VALUE)).toBeNull();
    expect(stock.setFilters).not.toHaveBeenCalled();
  });

  it("sem limite na cópia, o filtro entra quando o servidor responde que o aviso está ligado", () => {
    setSearch("?filtro=saldo-baixo");
    stock.threshold = { lowStockThreshold: null, read: false, settled: false };
    stock.state = ready([1]);
    const view = render(page());
    expect(stock.setFilters).not.toHaveBeenCalled();
    stock.threshold = { lowStockThreshold: 3, read: true, settled: true };
    view.rerender(page());
    expect(stock.setFilters).toHaveBeenCalledWith({ stock: "low" });
  });

  it("a cópia que dizia desligado não decide: o filtro espera a resposta do servidor", () => {
    setSearch("?filtro=saldo-baixo");
    stock.threshold = { lowStockThreshold: null, read: true, settled: false };
    stock.state = ready([1]);
    const view = render(page());
    expect(stock.setFilters).not.toHaveBeenCalled();
    stock.threshold = { lowStockThreshold: 3, read: true, settled: true };
    view.rerender(page());
    expect(stock.setFilters).toHaveBeenCalledWith({ stock: "low" });
  });

  it("o filtro Baixo escolhido volta a Todas quando o servidor diz que o aviso foi desligado", () => {
    stock.filters = { stock: "low" };
    stock.threshold = { lowStockThreshold: null, read: true, settled: true };
    stock.state = ready([1]);
    render(page());
    expect(stock.setFilters).toHaveBeenCalledWith({ stock: "all" });
  });
});
