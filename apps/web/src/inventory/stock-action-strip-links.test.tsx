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
  stockAttentionLinks,
  stockLoaded,
} from "./stock-list-model";

const stock = vi.hoisted(() => ({
  links: [] as StockAttentionLink[],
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
    filters: { archived: false, attention: "", query: "", ...initialFilters },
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

const count = (value: number) => ({ count: value, more: false });
const allThree = () =>
  stockAttentionLinks({
    lowStock: count(1),
    unknownCost: count(2),
    withoutStock: count(3),
  });

const WITHOUT_STOCK = "3 variantes sem saldo";
const LOW_STOCK = "1 com saldo baixo";
const UNKNOWN_COST = "2 sem custo";

const page = () => (
  <StaticOrganizationProvider organization={ORGANIZATION}>
    <InventoryPage />
  </StaticOrganizationProvider>
);

const link = (name: string) =>
  screen.getByRole("link", { name: attentionLinkName(name) });

/** The sentence after "Precisa de ação", as read, with the glued spaces written as plain ones. */
const sentence = () =>
  screen
    .getByRole("link", { name: attentionLinkName(WITHOUT_STOCK) })
    .parentElement?.textContent?.replaceAll("\u00a0", " ");

beforeEach(() => {
  window.history.replaceState(null, "", "/inventory");
  window.localStorage.clear();
  window.sessionStorage.clear();
  stock.links = allThree();
  stock.state = stockLoaded(
    initialStockListState(),
    { entries: [ENTRY], nextCursor: null },
    "k",
    null
  );
});

afterEach(cleanup);

describe("os avisos do topo do Estoque lidos em uma linha", () => {
  it("com três avisos, um ponto separa um do outro, sem ponto antes do primeiro", () => {
    render(page());
    expect(sentence()).toBe(
      `${WITHOUT_STOCK} · ${LOW_STOCK} · ${UNKNOWN_COST}`
    );
  });

  it("com um aviso só, a linha é o aviso, sem ponto", () => {
    stock.links = stockAttentionLinks({
      unknownCost: count(0),
      withoutStock: count(3),
    });
    render(page());
    expect(sentence()).toBe(WITHOUT_STOCK);
  });
});

describe("o foco de um aviso que não é o primeiro", () => {
  it.each([
    ["o segundo", LOW_STOCK, "low-stock"],
    ["o terceiro", UNKNOWN_COST, "unknown-cost"],
  ])(
    "vai ao título quando %s sai com o foco e os outros ficam",
    (_position, name, id) => {
      const { rerender } = render(page());
      const focused = link(name);
      focused.focus();
      fireEvent.focus(focused);
      stock.links = allThree().filter((other) => other.id !== id);
      rerender(page());
      expect(
        screen.queryByRole("link", { name: attentionLinkName(name) })
      ).toBeNull();
      expect(document.activeElement).toBe(
        screen.getByRole("heading", { name: "Estoque" })
      );
    }
  );
});
