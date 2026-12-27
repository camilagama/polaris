// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { attentionLinkName } from "./attention-link-name";
import { InventoryPage } from "./inventory-page";
import {
  initialStockListState,
  type StockAttentionLink,
  type StockListState,
  stockLoaded,
  stockLoadFailed,
} from "./stock-list-model";

const stock = vi.hoisted(() => ({
  attention: {
    links: [] as StockAttentionLink[],
    unavailable: false,
  },
  online: true,
  setFilters: vi.fn(),
  state: undefined as unknown as StockListState,
}));

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));
vi.mock("../offline/runtime/use-local-workspace", () => ({
  useLocalWorkspace: () => ({ online: stock.online }),
}));
vi.mock("./use-stock-attention", () => ({
  useStockAttention: (_organizationId: string, enabled: boolean) =>
    enabled ? stock.attention : { links: [], unavailable: false },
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

const WITHOUT_STOCK: StockAttentionLink = {
  href: "/inventory?filtro=sem-saldo",
  id: "without-stock",
  text: "3 variantes sem saldo",
};
const UNKNOWN_COST: StockAttentionLink = {
  href: "/inventory?filtro=sem-custo",
  id: "unknown-cost",
  text: "2 sem custo",
};

const ATTENTION_LINKS = /sem (saldo|custo)/;
const UNAVAILABLE_TEXT = "Avisos do estoque indisponíveis agora.";

const page = () => (
  <StaticOrganizationProvider organization={ORGANIZATION}>
    <InventoryPage />
  </StaticOrganizationProvider>
);

const ENTRY = {
  isDefaultVariant: false,
  listPrice: null,
  movingAverageCost: "10.000000",
  productId: "11111111-1111-4111-8111-000000000001",
  productName: "Camiseta",
  productStatus: "active" as const,
  quantity: 5,
  sku: null,
  updatedAt: "2026-10-09T12:00:00.000Z",
  values: [],
  variantId: "variant-1",
  version: 3,
};

const ready = () =>
  stockLoaded(
    initialStockListState(),
    { entries: [ENTRY], nextCursor: null },
    "k",
    null
  );
const fullError = () =>
  stockLoadFailed(initialStockListState(), new Error("x"), "k");

const title = () => screen.getByRole("heading", { name: "Estoque" });
const link = (name: string) =>
  screen.getByRole("link", { name: attentionLinkName(name) });

function focusing(element: HTMLElement) {
  element.focus();
  fireEvent.focus(element);
}

beforeEach(() => {
  // the click on a link of the list writes in the entry of the history: each test starts on its own
  window.history.replaceState(null, "", "/inventory");
  stock.online = true;
  stock.setFilters.mockReset();
  stock.state = ready();
  stock.attention = {
    links: [WITHOUT_STOCK, UNKNOWN_COST],
    unavailable: false,
  };
});

afterEach(cleanup);

describe("o foco dos avisos do topo do Estoque quando eles saem sozinhos", () => {
  it("vai ao título quando a conexão cai com o foco num aviso", () => {
    const { rerender } = render(page());
    focusing(link(UNKNOWN_COST.text));
    stock.online = false;
    rerender(page());
    expect(screen.queryAllByRole("link", { name: ATTENTION_LINKS })).toEqual(
      []
    );
    expect(document.activeElement).toBe(title());
  });

  it("vai ao título quando a releitura falha com o foco num aviso", () => {
    const { rerender } = render(page());
    focusing(link(WITHOUT_STOCK.text));
    stock.attention = { links: [], unavailable: true };
    rerender(page());
    expect(screen.getByText(UNAVAILABLE_TEXT)).toBeTruthy();
    expect(document.activeElement).toBe(title());
  });

  it("vai ao título quando a lista falha com o foco num aviso", () => {
    const { rerender } = render(page());
    focusing(link(WITHOUT_STOCK.text));
    stock.state = fullError();
    rerender(page());
    expect(
      screen.queryByRole("link", {
        name: attentionLinkName(WITHOUT_STOCK.text),
      })
    ).toBeNull();
    expect(document.activeElement).toBe(title());
  });

  it("vai ao título quando sai o único aviso e o foco estava nele", () => {
    stock.attention = { links: [UNKNOWN_COST], unavailable: false };
    const { rerender } = render(page());
    focusing(link(UNKNOWN_COST.text));
    stock.attention = { links: [], unavailable: false };
    rerender(page());
    expect(document.activeElement).toBe(title());
  });

  it("vai ao título quando sai um dos dois avisos e o foco estava nele", () => {
    const { rerender } = render(page());
    focusing(link(WITHOUT_STOCK.text));
    stock.attention = { links: [UNKNOWN_COST], unavailable: false };
    rerender(page());
    expect(
      screen.queryByRole("link", {
        name: attentionLinkName(WITHOUT_STOCK.text),
      })
    ).toBeNull();
    expect(document.activeElement).toBe(title());
  });

  it("vai ao título quando o foco passou de um aviso ao outro antes de saírem", () => {
    const { rerender } = render(page());
    focusing(link(WITHOUT_STOCK.text));
    focusing(link(UNKNOWN_COST.text));
    stock.online = false;
    rerender(page());
    expect(document.activeElement).toBe(title());
  });

  it("não mexe no foco do aviso que continua quando o outro sai", () => {
    const { rerender } = render(page());
    focusing(link(UNKNOWN_COST.text));
    stock.attention = { links: [UNKNOWN_COST], unavailable: false };
    rerender(page());
    expect(document.activeElement).toBe(link(UNKNOWN_COST.text));
  });

  it("não mexe no foco de quem estava em outro controle", () => {
    const { rerender } = render(page());
    focusing(link(WITHOUT_STOCK.text));
    const search = screen.getByRole("searchbox");
    focusing(search);
    stock.online = false;
    rerender(page());
    expect(document.activeElement).toBe(screen.getByRole("searchbox"));
  });

  it("não mexe no foco de quem não estava em nada", () => {
    const { rerender } = render(page());
    stock.online = false;
    rerender(page());
    expect(document.activeElement).toBe(document.body);
  });

  it("não puxa o foco ao título quando quem o largou não foi a outro campo", () => {
    const { rerender } = render(page());
    const aviso = link(WITHOUT_STOCK.text);
    focusing(aviso);
    aviso.blur();
    stock.online = false;
    rerender(page());
    expect(document.activeElement).toBe(document.body);
  });

  it("não mexe no foco quando os avisos voltam", () => {
    stock.attention = { links: [], unavailable: false };
    const { rerender } = render(page());
    stock.attention = { links: [WITHOUT_STOCK], unavailable: false };
    rerender(page());
    expect(document.activeElement).toBe(document.body);
  });

  it("tocar no aviso aplica o filtro e o foco fica nele", () => {
    render(page());
    const aviso = link(WITHOUT_STOCK.text);
    focusing(aviso);
    fireEvent.click(aviso);
    expect(stock.setFilters).toHaveBeenCalledTimes(1);
    expect(stock.setFilters).toHaveBeenCalledWith({
      includeArchived: false,
      query: "",
      stock: "without_stock",
      unknownCost: false,
    });
    expect(document.activeElement).toBe(link(WITHOUT_STOCK.text));
  });
});
