// @vitest-environment happy-dom
import type { InventoryBalanceEntryReadModel } from "@polaris/contracts";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useSyncExternalStore } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { InventoryPage } from "./inventory-page";
import {
  initialStockListState,
  type StockListState,
  stockLoaded,
} from "./stock-list-model";

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  online: true,
  state: undefined as unknown as StockListState,
  workspaceOnline: true,
}));

vi.mock("../app-shell/address", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../app-shell/address")>()),
  navigateInApp: mocks.navigate,
}));
vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionOnline: () =>
    useSyncExternalStore(
      () => () => undefined,
      () => mocks.online
    ),
}));
vi.mock("../lib/orpc", () => ({ orpcClient: {} }));
vi.mock("../offline/runtime/use-local-workspace", () => ({
  useLocalWorkspace: () => ({ online: mocks.workspaceOnline }),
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
    filters: {
      archived: false,
      attention: "",
      query: "",
      stock: "all",
      unknownCost: false,
    },
    listKey: "k",
    loadMore: () => undefined,
    reload: () => undefined,
    setFilters: () => undefined,
    state: mocks.state,
  }),
}));

const OWNER = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};
const WITHOUT_ROLE = { ...OWNER, role: "staff" };

const REFRESH = /atualizar/i;
const LABEL = { name: "Dar entrada por planilha" };
const REASON = "Dar entrada por planilha precisa de conexão.";
const HREF = "/products?importar=entrada";

const entry = (): InventoryBalanceEntryReadModel => ({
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
  variantId: "variant-1",
  version: 3,
});

function renderPage(
  entries: InventoryBalanceEntryReadModel[],
  organization = OWNER
) {
  mocks.state = stockLoaded(
    initialStockListState(),
    { entries, nextCursor: null },
    "k",
    null
  );
  return render(
    <StaticOrganizationProvider organization={organization}>
      <InventoryPage />
    </StaticOrganizationProvider>
  );
}

beforeEach(() => {
  // the click on a link of the list writes in the entry of the history: each test starts on its own
  window.history.replaceState(null, "", "/inventory");
  mocks.navigate.mockReset();
  mocks.online = true;
  mocks.workspaceOnline = true;
});

afterEach(cleanup);

describe("Dar entrada por planilha na linha do título do Estoque", () => {
  it("é um botão de contorno na linha do título, depois do Atualizar", () => {
    renderPage([entry()]);
    const link = screen.getByRole("link", LABEL);
    expect(link.getAttribute("href")).toBe(HREF);
    expect(link.hasAttribute("aria-disabled")).toBe(false);
    expect(link.getAttribute("data-slot")).toBe("button");
    expect(link.className).toContain("border-border");
    const line = link.closest("[data-title-line]");
    expect(line).not.toBeNull();
    const refresh = screen.getByRole("button", { name: REFRESH });
    expect(line?.contains(refresh)).toBe(true);
    expect(refresh.compareDocumentPosition(link)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING
    );
    expect(screen.queryByText(REASON)).toBeNull();
  });

  it("o clique simples navega dentro do app, sem recarregar", () => {
    renderPage([entry()]);
    const notPrevented = fireEvent.click(screen.getByRole("link", LABEL));
    expect(notPrevented).toBe(false);
    expect(mocks.navigate).toHaveBeenCalledTimes(1);
    expect(mocks.navigate).toHaveBeenCalledWith(HREF);
  });

  it("Ctrl ou Cmd+clique deixa o navegador abrir outra aba", () => {
    renderPage([entry()]);
    const link = screen.getByRole("link", LABEL);
    expect(fireEvent.click(link, { ctrlKey: true })).toBe(true);
    expect(fireEvent.click(link, { metaKey: true })).toBe(true);
    expect(mocks.navigate).not.toHaveBeenCalled();
  });

  it("sem conexão do navegador fica aria-disabled, diz o motivo e não navega", () => {
    mocks.online = false;
    renderPage([entry()]);
    const link = screen.getByRole("link", LABEL);
    expect(link.getAttribute("aria-disabled")).toBe("true");
    const reason = screen.getByText(REASON);
    expect(link.getAttribute("aria-describedby")).toBe(reason.id);
    expect(fireEvent.click(link)).toBe(false);
    expect(mocks.navigate).not.toHaveBeenCalled();
  });

  it("com a cópia do aparelho sem conexão também fica desligado", () => {
    mocks.workspaceOnline = false;
    renderPage([entry()]);
    const link = screen.getByRole("link", LABEL);
    expect(link.getAttribute("aria-disabled")).toBe("true");
    expect(link.getAttribute("aria-describedby")).toBe(
      screen.getByText(REASON).id
    );
    fireEvent.click(link);
    expect(mocks.navigate).not.toHaveBeenCalled();
  });

  it("a cópia do aparelho cai e volta com a tela aberta, sem trocar a ordem dos ganchos", () => {
    const { rerender } = renderPage([entry()]);
    const page = () => (
      <StaticOrganizationProvider organization={OWNER}>
        <InventoryPage />
      </StaticOrganizationProvider>
    );
    mocks.workspaceOnline = false;
    rerender(page());
    expect(screen.getByRole("link", LABEL).getAttribute("aria-disabled")).toBe(
      "true"
    );
    mocks.workspaceOnline = true;
    rerender(page());
    expect(screen.getByRole("link", LABEL).hasAttribute("aria-disabled")).toBe(
      false
    );
  });

  it("sem nenhuma variante o botão não é desenhado", () => {
    renderPage([]);
    expect(screen.queryByRole("link", LABEL)).toBeNull();
    expect(screen.queryByText(REASON)).toBeNull();
  });

  it("papel sem leitura do catálogo e ajuste do estoque não vê o botão", () => {
    renderPage([entry()], WITHOUT_ROLE);
    expect(screen.queryByRole("link", LABEL)).toBeNull();
  });
});
