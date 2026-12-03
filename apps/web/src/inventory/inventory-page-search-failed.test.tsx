// @vitest-environment happy-dom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { InventoryPage } from "./inventory-page";
import {
  initialStockListState,
  type StockFilters,
  stockLoaded,
  stockLoadFailed,
} from "./stock-list-model";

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
  useStockList: () => {
    const [filters, setAll] = useState<StockFilters>({
      includeArchived: false,
      query: "",
      stock: "all",
      unknownCost: false,
    });
    const state =
      filters.query === ""
        ? stockLoaded(
            initialStockListState(),
            {
              entries: [
                {
                  isDefaultVariant: false,
                  listPrice: null,
                  movingAverageCost: "10.000000",
                  productId: "11111111-1111-4111-8111-111111111111",
                  productName: "Camiseta Polaris",
                  productStatus: "active",
                  quantity: 5,
                  sku: null,
                  updatedAt: "2026-10-09T12:00:00.000Z",
                  values: [],
                  variantId: "variant-1",
                  version: 3,
                },
              ],
              nextCursor: null,
            },
            "k",
            null
          )
        : stockLoadFailed(initialStockListState(), new Error("x"), "k");
    return {
      applyBalance: () => undefined,
      filters,
      listKey: "k",
      loadMore: () => undefined,
      reload: () => undefined,
      setFilters: (changes: Partial<StockFilters>) =>
        setAll((current) => ({ ...current, ...changes })),
      state,
    };
  },
}));

const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "staff",
  timezone: "America/Sao_Paulo",
};

afterEach(cleanup);

describe("busca do Estoque que falhou", () => {
  it("a falha da busca mantém o foco no campo, que lê o alerta, e limpar a busca traz a lista de volta", async () => {
    render(
      <StaticOrganizationProvider organization={ORGANIZATION}>
        <InventoryPage />
      </StaticOrganizationProvider>
    );
    const search = screen.getByRole("searchbox", {
      name: "Buscar no estoque",
    }) as HTMLInputElement;
    search.focus();
    fireEvent.change(search, { target: { value: "camisa" } });

    await screen.findByRole("alert");
    expect(screen.queryByText("Camiseta Polaris")).toBeNull();
    expect(document.activeElement).toBe(search);
    expect(search.disabled).toBe(false);
    expect(search.value).toBe("camisa");
    const reason = screen.getByRole("alert").querySelector("span[id]");
    expect(reason?.textContent).toBe("Não foi possível carregar o estoque.");
    expect(search.getAttribute("aria-describedby")?.split(" ")).toContain(
      reason?.id
    );

    fireEvent.click(screen.getByRole("button", { name: "Limpar busca" }));

    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(screen.getByText("Camiseta Polaris")).toBeTruthy();
    expect(search.value).toBe("");
    expect(search.readOnly).toBe(false);
    expect(document.activeElement).toBe(search);
  });
});
