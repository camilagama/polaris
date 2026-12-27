// @vitest-environment happy-dom
import {
  cleanup,
  configure,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { InventoryPage } from "./inventory-page";
import { StockFiltersBar } from "./stock-filters";
import { defaultStockFilters } from "./stock-list-model";

const rpc = vi.hoisted(() => ({ listBalances: vi.fn() }));

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    inventory: { listBalances: rpc.listBalances },
    stockSettings: { get: async () => ({ lowStockThreshold: 3 }) },
  },
}));
vi.mock("../offline/runtime/use-local-workspace", () => ({
  useLocalWorkspace: () => null,
}));
// a pill taken out stays on the page while its exit runs, which never ends here
vi.mock("@/lib/motion-level", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/motion-level")>()),
  useMotionLevel: () => "none" as const,
}));
vi.mock("./use-stock-attention", () => ({
  useStockAttention: () => ({ links: [], unavailable: false }),
}));
vi.mock("./use-stock-entry-link", () => ({
  useStockEntryLink: () => ({ status: "none" }),
}));

// a busy machine takes longer than the defaults to draw the whole page
configure({ asyncUtilTimeout: 10_000 });
vi.setConfig({ testTimeout: 30_000 });

const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "staff",
  timezone: "America/Sao_Paulo",
};

const COST_ITEM = /Custo desconhecido/;

const lastRequest = () => rpc.listBalances.mock.lastCall?.[0];

const open = (address: string) => {
  window.history.replaceState(null, "", address);
  render(
    <StaticOrganizationProvider organization={ORGANIZATION}>
      <InventoryPage />
    </StaticOrganizationProvider>
  );
};

async function openFilterMenu() {
  const trigger = screen.getByRole("button", { name: "Filtrar" });
  fireEvent.pointerDown(trigger, { button: 0, pointerType: "mouse" });
  fireEvent.mouseDown(trigger, { button: 0 });
  fireEvent.click(trigger);
  return within(await screen.findByRole("menu"));
}

const pill = (name: string) => screen.queryByRole("button", { name });

beforeEach(() => {
  window.localStorage.clear();
  rpc.listBalances.mockReset();
  rpc.listBalances.mockResolvedValue({ entries: [], nextCursor: null });
});

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/");
});

describe("escolher mais um filtro no Estoque", () => {
  it("com Baixo escolhido, incluir os arquivados mantém o Baixo e liga o segundo", async () => {
    open("/inventory?filtro=saldo-baixo");
    // the limit arrives after the first read, which is empty and draws no bar
    await screen.findByRole("button", { name: "Saldo: Baixo, editar" });
    const menu = await openFilterMenu();
    fireEvent.click(menu.getByText("Incluir arquivados"));

    await waitFor(() =>
      expect(pill("Tirar o filtro Arquivados incluídos")).not.toBeNull()
    );
    expect(
      screen.getByRole("button", { name: "Saldo: Baixo, editar" })
    ).toBeTruthy();
    await waitFor(() =>
      expect(lastRequest()).toMatchObject({
        productStatus: "all",
        stock: "low",
      })
    );
  });

  it("Custo desconhecido vira pílula ao ser escolhido, e tirar a pílula desliga o filtro", async () => {
    open("/inventory?busca=caneca");
    await screen.findByText("Nenhuma variante com “caneca”.");
    const menu = await openFilterMenu();
    fireEvent.click(menu.getByText("Custo desconhecido"));

    await waitFor(() =>
      expect(pill("Tirar o filtro Custo desconhecido")).not.toBeNull()
    );
    await waitFor(() =>
      expect(lastRequest()).toMatchObject({ cost: "unknown" })
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Tirar o filtro Custo desconhecido" })
    );
    await waitFor(() =>
      expect(pill("Tirar o filtro Custo desconhecido")).toBeNull()
    );
    await waitFor(() => expect(lastRequest()).not.toHaveProperty("cost"));
  });
});

describe("a conexão muda com a barra na tela", () => {
  const onChange = vi.fn();
  const bar = (offline: boolean) => (
    <StockFiltersBar
      filters={defaultStockFilters}
      leading={null}
      offline={offline}
      onChange={onChange}
    />
  );
  const costItem = (menu: Awaited<ReturnType<typeof openFilterMenu>>) =>
    menu.getByRole("menuitemcheckbox", { name: COST_ITEM });

  beforeEach(() => onChange.mockReset());

  it("caiu: Custo desconhecido fica desligado, diz o motivo e não liga", async () => {
    const { rerender } = render(bar(false));
    rerender(bar(true));
    const item = costItem(await openFilterMenu());
    expect(item.getAttribute("aria-disabled")).toBe("true");
    expect(item.textContent).toContain("Só com conexão");
    fireEvent.click(item);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("voltou: Custo desconhecido liga de novo", async () => {
    const { rerender } = render(bar(true));
    rerender(bar(false));
    const item = costItem(await openFilterMenu());
    expect(item.getAttribute("aria-disabled")).not.toBe("true");
    expect(item.textContent).not.toContain("Só com conexão");
    fireEvent.click(item);
    expect(onChange).toHaveBeenCalledWith({
      includeArchived: false,
      stock: "all",
      unknownCost: true,
    });
  });
});
