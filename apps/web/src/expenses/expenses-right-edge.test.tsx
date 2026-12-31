// @vitest-environment happy-dom
import type { ExpenseCategoryReadModel } from "@polaris/contracts";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const list = vi.fn();
const listCategories = vi.fn();
const listRules = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    expense: {
      list: (input: unknown) => list(input),
      listCategories: (input: unknown) => listCategories(input),
      listRules: (input: unknown) => listRules(input),
    },
  },
}));

vi.mock("../lib/motion-level", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/motion-level")>()),
  useMotionLevel: () => "none" as const,
}));

vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionOnline: () => true,
}));

// the chunks of the two tabs of Produtos are not what is under test: only the strip is
vi.mock("../catalog/products-page", () => ({ ProductsPage: () => null }));
vi.mock("../catalog/categories-page", () => ({ CategoriesPage: () => null }));

import { SectionTabs } from "@/ui/section-tabs";
import { CatalogProductsScreen } from "../catalog/catalog-products-screen";
import { REGISTRY_LIST_WIDTH } from "../catalog/screen-parts";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { ExpenseByCategory } from "./expense-by-category";
import { ExpensesPage } from "./expenses-page";

const NOW = new Date("2026-11-15T15:00:00.000Z");

const category = (id: string, name: string): ExpenseCategoryReadModel => ({
  archivedAt: null,
  createdAt: "2026-10-01T12:00:00.000Z",
  groupKey: "operational",
  id,
  name,
  organizationId: "org_1",
  status: "active",
  systemKey: null,
  updatedAt: "2026-10-01T12:00:00.000Z",
  version: 1,
});

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  list.mockResolvedValue({
    count: 0,
    expenses: [],
    nextCursor: null,
    total: "0.00",
    totalsByCategory: [],
  });
  listCategories.mockResolvedValue({ categories: [] });
  listRules.mockResolvedValue({ rules: [] });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

function renderExpenses(address: string) {
  window.history.replaceState(null, "", address);
  return render(
    <StaticOrganizationProvider
      organization={{
        id: "org_1",
        name: "Loja do teste",
        role: "owner",
        timezone: "America/Sao_Paulo",
      }}
    >
      <ExpensesPage />
    </StaticOrganizationProvider>
  );
}

/** The box that carries the rule under the tabs: the list sits in its scroll box, and the scroll box in it. */
function stripOf(label: string): HTMLElement {
  const strip = screen.getByRole("tablist", { name: label }).parentElement
    ?.parentElement;
  if (!strip) {
    throw new Error(`a faixa de abas "${label}" não está na tela`);
  }
  return strip;
}

function expectOnlyTheStripLimited(strip: HTMLElement) {
  expect(strip.classList.contains(REGISTRY_LIST_WIDTH)).toBe(true);
  const panels = screen.getAllByRole("tabpanel", { hidden: true });
  for (const box of [strip.parentElement, ...panels]) {
    expect(box?.classList.contains(REGISTRY_LIST_WIDTH)).toBe(false);
  }
}

describe("a borda direita de Despesas e de Produtos", () => {
  it.each([
    ["recorrentes", "data-rule-new", "Nova despesa recorrente"],
    ["categorias", "data-category-new", "Nova categoria"],
  ])(
    "o botão de criar de %s vai para a direita quando desce de linha",
    async (view, mark, name) => {
      renderExpenses(`/expenses?ver=${view}`);
      const button = await screen.findByRole("button", { name });

      expect(button.hasAttribute(mark)).toBe(true);
      expect(button.classList.contains("ml-auto")).toBe(true);
    }
  );

  it("o cartão Por categoria fica mais estreito que a lista, para nome e valor não se afastarem", () => {
    render(
      <ExpenseByCategory
        categories={[category("c1", "Aluguel"), category("c2", "Frete")]}
        categoriesLoading={false}
        filters={{ categoryId: "", month: "2026-11", status: "active" }}
        onPick={vi.fn()}
        organizationId="org_1"
        state={{
          count: 2,
          error: null,
          expenses: [],
          isLoading: false,
          isLoadingMore: false,
          nextCursor: null,
          total: "300.00",
          totalsByCategory: [
            { categoryId: "c1", count: 1, total: "200.00" },
            { categoryId: "c2", count: 1, total: "100.00" },
          ],
        }}
      />
    );
    const block = screen.getByRole("region", { name: "Por categoria" });

    expect(block.classList.contains("max-w-2xl")).toBe(true);
    expect(block.classList.contains(REGISTRY_LIST_WIDTH)).toBe(false);
  });

  it("o fio das abas de Despesas para na largura da lista, sem estreitar os painéis", () => {
    renderExpenses("/expenses");

    expectOnlyTheStripLimited(stripOf("Lançamentos, recorrentes e categorias"));
  });

  it("o fio das abas de Produtos para na largura da lista, sem estreitar os painéis", () => {
    window.history.replaceState(null, "", "/products");
    render(<CatalogProductsScreen />);

    expectOnlyTheStripLimited(stripOf("Produtos e categorias"));
  });

  it("sem o limite pedido, a faixa segue na largura toda", () => {
    render(
      <SectionTabs
        label="Outra tela"
        tabs={[
          { content: null, label: "Um", value: "um" },
          { content: null, label: "Dois", value: "dois" },
        ]}
      />
    );

    expect(stripOf("Outra tela").classList.contains(REGISTRY_LIST_WIDTH)).toBe(
      false
    );
  });
});
