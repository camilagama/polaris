// @vitest-environment happy-dom
import { cleanup, render, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { REGISTRY_LIST_WIDTH } from "../catalog/screen-parts";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { InventoryPage } from "./inventory-page";
import { initialStockListState, type StockListState } from "./stock-list-model";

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
    filters: { archived: false, attention: "", query: "" },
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

const REFRESH_NAME = /atualizar/i;

beforeEach(() => {
  stock.state = initialStockListState();
});

afterEach(cleanup);

describe("a linha do título do Estoque", () => {
  it("tem a largura da lista, com o Atualizar no fim dela", () => {
    const { container } = render(
      <StaticOrganizationProvider organization={ORGANIZATION}>
        <InventoryPage />
      </StaticOrganizationProvider>
    );
    const line = container.querySelector("[data-title-line]");
    expect(line?.classList.contains(REGISTRY_LIST_WIDTH)).toBe(true);
    expect(
      within(line as HTMLElement).getByRole("button", { name: REFRESH_NAME })
    ).toBeDefined();
  });
});
