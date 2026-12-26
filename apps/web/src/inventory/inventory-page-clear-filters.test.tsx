// @vitest-environment happy-dom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { InventoryPage } from "./inventory-page";
import {
  defaultStockFilters,
  initialStockListState,
  type StockFilters,
  stockListView,
  stockLoaded,
} from "./stock-list-model";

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

const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "staff",
  timezone: "America/Sao_Paulo",
};

const CLEAR = { name: "Limpar filtros" };
const REMOVE_PILL = { name: /^Tirar o filtro/ };

const lastRequest = () => rpc.listBalances.mock.lastCall?.[0];

const open = (address: string) => {
  window.history.replaceState(null, "", address);
  render(
    <StaticOrganizationProvider organization={ORGANIZATION}>
      <InventoryPage />
    </StaticOrganizationProvider>
  );
};

beforeEach(() => {
  window.localStorage.clear();
  rpc.listBalances.mockReset();
  rpc.listBalances.mockResolvedValue({ entries: [], nextCursor: null });
});

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/");
});

describe("Limpar filtros do Estoque sem resultado", () => {
  it.each([
    [
      "sem saldo",
      "/inventory?filtro=sem-saldo",
      "Todas as variantes têm saldo.",
    ],
    [
      "sem custo",
      "/inventory?filtro=sem-custo",
      "Todas as variantes têm custo.",
    ],
  ])(
    "com o filtro %s, o botão vem abaixo da frase",
    async (_, address, sentence) => {
      open(address);
      const said = await screen.findByText(sentence);
      const button = screen.getByRole("button", CLEAR);
      expect(said.compareDocumentPosition(button)).toBe(
        Node.DOCUMENT_POSITION_FOLLOWING
      );
    }
  );

  it.each([
    ["sem custo", "sem-custo"],
    ["sem saldo", "sem-saldo"],
  ])(
    "com o filtro %s, o toque tira todas as pílulas, mantém a busca, relê a lista e leva o foco a Filtrar",
    async (_, filter) => {
      open(`/inventory?filtro=${filter}&busca=caneca&arquivados=1`);
      await screen.findByText(
        "Nenhuma variante encontrada para “caneca” com estes filtros."
      );
      const reads = rpc.listBalances.mock.calls.length;
      const button = screen.getByRole("button", CLEAR);
      button.focus();
      fireEvent.click(button);

      await screen.findByText("Nenhuma variante com “caneca”.");
      expect(rpc.listBalances.mock.calls.length).toBeGreaterThan(reads);
      expect(lastRequest()).toMatchObject({
        productStatus: "active",
        query: "caneca",
        stock: "all",
      });
      expect(lastRequest()).not.toHaveProperty("cost");
      expect(screen.queryByRole("button", REMOVE_PILL)).toBeNull();
      expect(
        screen.getByRole<HTMLInputElement>("searchbox", {
          name: "Buscar no estoque",
        }).value
      ).toBe("caneca");
      expect(screen.queryByRole("button", CLEAR)).toBeNull();
      await waitFor(() =>
        expect(document.activeElement).toBe(
          screen.getByRole("button", { name: "Filtrar" })
        )
      );
    }
  );

  it("quando a barra sai junto, o foco vai para o título", async () => {
    open("/inventory?filtro=sem-saldo");
    fireEvent.click(await screen.findByRole("button", CLEAR));
    await screen.findByText("Nenhuma variante cadastrada.");
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("heading", { level: 1, name: "Estoque" })
      )
    );
  });

  it.each([
    ["só a busca", "/inventory?busca=caneca", "Nenhuma variante com “caneca”."],
    [
      "a busca com os arquivados",
      "/inventory?busca=caneca&arquivados=1",
      "Nenhuma variante com “caneca”.",
    ],
    ["a loja sem variante", "/inventory", "Nenhuma variante cadastrada."],
    [
      "só os arquivados",
      "/inventory?arquivados=1",
      "Nenhuma variante cadastrada.",
    ],
  ])("com %s não há botão", async (_, address, sentence) => {
    open(address);
    await screen.findByText(sentence);
    expect(screen.queryByRole("button", CLEAR)).toBeNull();
  });
});

const emptyReadFor = (read: Partial<StockFilters>) =>
  stockLoaded(initialStockListState(), { entries: [], nextCursor: null }, "k", {
    ...defaultStockFilters,
    ...read,
  });

describe("o botão segue o filtro com que a lista foi lida", () => {
  it.each<[string, Partial<StockFilters>, boolean]>([
    ["com saldo", { stock: "with_stock" }, false],
    ["saldo baixo", { stock: "low" }, false],
    ["sem saldo, com busca", { query: "azul", stock: "without_stock" }, false],
    ["saldo e custo juntos", { stock: "low", unknownCost: true }, false],
    [
      "saldo e custo juntos, com busca",
      { query: "azul", stock: "with_stock", unknownCost: true },
      false,
    ],
    ["sem custo, sem conexão", { unknownCost: true }, true],
  ])("%s", (_, read, offline) => {
    expect(
      stockListView(emptyReadFor(read), defaultStockFilters, offline)
    ).toMatchObject({ kind: "empty", clearFilters: true });
  });

  it("pílula recém-tirada ou recém-posta não muda o botão antes da leitura nova", () => {
    expect(
      stockListView(emptyReadFor({ stock: "low" }), defaultStockFilters)
    ).toMatchObject({ clearFilters: true });
    expect(
      stockListView(emptyReadFor({ query: "azul" }), {
        ...defaultStockFilters,
        stock: "low",
      })
    ).toMatchObject({ clearFilters: false });
  });
});
