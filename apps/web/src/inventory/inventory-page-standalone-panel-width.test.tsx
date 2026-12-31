// @vitest-environment happy-dom
import type { InventoryBalanceEntryReadModel } from "@polaris/contracts";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { REGISTRY_LIST_WIDTH } from "../catalog/screen-parts";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { InventoryPage } from "./inventory-page";
import {
  initialStockListState,
  type StockListState,
  stockLoaded,
  stockMoreFailed,
  stockMoreStarted,
} from "./stock-list-model";

const world = vi.hoisted(() => ({
  entryLink: { status: "none" } as unknown,
  state: undefined as unknown as StockListState,
  workspace: null as unknown,
}));

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));
vi.mock("../offline/runtime/use-local-workspace", () => ({
  useLocalWorkspace: () => world.workspace,
}));
vi.mock("./use-stock-attention", () => ({
  useStockAttention: () => ({ links: [], unavailable: false }),
}));
vi.mock("./use-stock-entry-link", () => ({
  useStockEntryLink: () => world.entryLink,
}));
vi.mock("./use-stock-list", () => ({
  useStockList: () => ({
    applyBalance: () => undefined,
    filters: {
      includeArchived: false,
      query: "",
      stock: "all",
      unknownCost: false,
    },
    listKey: "k",
    loadMore: () => undefined,
    reload: () => Promise.resolve(),
    setFilters: () => undefined,
    state: world.state,
  }),
}));

const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};

const entry: InventoryBalanceEntryReadModel = {
  isDefaultVariant: true,
  listPrice: null,
  movingAverageCost: "10.000000",
  productId: "11111111-1111-4111-8111-111111111111",
  productName: "Camiseta Polaris",
  productStatus: "active",
  quantity: 5,
  sku: null,
  updatedAt: "2026-10-09T12:00:00.000Z",
  values: [],
  variantId: "0199c2d0-0000-7000-8000-00000000b001",
  version: 3,
};

const LINK_FOUND = { entry, quantity: 2, status: "found" };
const RECEIVE_TITLE = "Receber estoque";
const RECEIVE_ROW = "Receber estoque de Camiseta Polaris";
const OFFLINE_TEXT = /Saldo do aparelho\. Receber/;
const MISSING_TEXT = /Não achamos esse item no estoque/;
const UNAVAILABLE_TEXT = /Não foi possível abrir este item/;
const MORE_FAILED_TEXT = /Não foi possível carregar mais/;

const listed = (nextCursor: string | null = null) =>
  stockLoaded(
    initialStockListState(),
    { entries: [entry], nextCursor },
    "k",
    null
  );

const renderPage = () =>
  render(
    <StaticOrganizationProvider organization={ORGANIZATION}>
      <InventoryPage />
    </StaticOrganizationProvider>
  );

/** Whether the element or one of its ancestors inside `limit` carries the width of the list. */
function hasListWidth(element: Element | null, limit: Element): boolean {
  for (let node = element; node && node !== limit; node = node.parentElement) {
    if (node.classList.contains(REGISTRY_LIST_WIDTH)) {
      return true;
    }
  }
  return false;
}

const alertSaying = (text: RegExp) =>
  screen.getByText(text).closest('[data-slot="alert"]');

beforeEach(() => {
  world.entryLink = { status: "none" };
  world.state = listed();
  world.workspace = null;
});

afterEach(cleanup);

describe("a coluna do Estoque tem a largura da lista", () => {
  it("o bloco do painel aberto pelo link tem a largura, e o painel da linha segue dentro dela, sem bloco", () => {
    world.entryLink = LINK_FOUND;
    const linked = renderPage();
    const block = screen
      .getByRole("region", { name: RECEIVE_TITLE })
      .closest('[data-block="plain"]');
    expect(block?.classList.contains(REGISTRY_LIST_WIDTH)).toBe(true);
    linked.unmount();

    world.entryLink = { status: "none" };
    const { container } = renderPage();
    fireEvent.click(screen.getByRole("button", { name: RECEIVE_ROW }));
    const panel = screen.getByRole("region", { name: RECEIVE_TITLE });
    const row = panel.closest("[data-stock-row]");
    expect(row).not.toBeNull();
    expect(container.querySelector('[data-block="plain"]')).toBeNull();
    expect(hasListWidth(panel, row as Element)).toBe(false);
  });

  it("o aviso de sem conexão tem a largura", () => {
    world.workspace = { online: false };
    const { container } = renderPage();
    expect(hasListWidth(alertSaying(OFFLINE_TEXT), container)).toBe(true);
  });

  it.each([
    ["missing", MISSING_TEXT],
    ["unavailable", UNAVAILABLE_TEXT],
  ])("o aviso de item do link (%s) tem a largura", (status, text) => {
    world.entryLink = { status };
    const { container } = renderPage();
    expect(hasListWidth(alertSaying(text), container)).toBe(true);
  });

  it("o aviso de que não carregou mais itens tem a largura", () => {
    world.state = stockMoreFailed(
      stockMoreStarted(listed("next"), "k"),
      new TypeError("Failed to fetch")
    );
    const { container } = renderPage();
    expect(hasListWidth(alertSaying(MORE_FAILED_TEXT), container)).toBe(true);
  });
});
