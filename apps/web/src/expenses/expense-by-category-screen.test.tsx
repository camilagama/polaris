// @vitest-environment happy-dom
import type {
  ExpenseCategoryReadModel,
  ExpenseCategoryTotalReadModel,
} from "@polaris/contracts";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ExpenseByCategory } from "./expense-by-category";
import type { ExpenseListState } from "./use-expense-list";

const RENT = "0199c2d0-0000-7000-8000-00000000c001";
const FREIGHT = "0199c2d0-0000-7000-8000-00000000c002";
const PICK_RENT = /Filtrar por Aluguel/;
const REDUCED_QUERY = "(prefers-reduced-motion: reduce)";
const COARSE_QUERY = "(pointer: coarse)";

const category = (id: string, name: string): ExpenseCategoryReadModel => ({
  archivedAt: null,
  createdAt: "2026-10-01T12:00:00.000Z",
  groupKey: "operational",
  id,
  name,
  organizationId: "org",
  status: "active",
  systemKey: null,
  updatedAt: "2026-10-01T12:00:00.000Z",
  version: 1,
});
const categories = [category(RENT, "Aluguel"), category(FREIGHT, "Frete")];

const split = (
  rent: string,
  freight: string
): ExpenseCategoryTotalReadModel[] => [
  { categoryId: RENT, categoryName: "Aluguel", count: 1, total: rent },
  { categoryId: FREIGHT, categoryName: "Frete", count: 1, total: freight },
];

const state = (
  totalsByCategory: ExpenseCategoryTotalReadModel[]
): ExpenseListState => ({
  count: 2,
  error: null,
  expenses: [],
  isLoading: false,
  isLoadingMore: false,
  nextCursor: null,
  total: "2000.00",
  totalsByCategory,
});

let stores = 0;
let frames: FrameRequestCallback[] = [];

function mount(list: ExpenseCategoryReadModel[] = categories) {
  stores += 1;
  const organizationId = `org-screen-${stores}`;
  const onPick = vi.fn();
  const read = state(split("1500.50", "499.50"));
  const element = (next: ExpenseListState, known = list) => (
    <ExpenseByCategory
      categories={known}
      categoriesLoading={known.length === 0}
      filters={{ categoryId: "", month: "2026-10", status: "active" }}
      onPick={onPick}
      organizationId={organizationId}
      state={next}
    />
  );
  const view = render(element(read));
  return {
    ...view,
    onPick,
    showCategories: () => view.rerender(element(read, categories)),
    showSplit: (totals: ExpenseCategoryTotalReadModel[]) =>
      view.rerender(element(state(totals))),
  };
}

const bars = () => [
  ...document.querySelectorAll<HTMLElement>("[data-share-bar]"),
];
const lines = () =>
  screen.getAllByRole("listitem").map((item) => item.textContent ?? "");

function device({ coarse = false, reduced = false, width = 1280 }) {
  vi.stubGlobal("innerWidth", width);
  vi.stubGlobal("innerHeight", 800);
  vi.spyOn(window, "matchMedia").mockImplementation(
    (query) =>
      ({
        addEventListener: () => undefined,
        matches:
          (query === REDUCED_QUERY && reduced) ||
          (query === COARSE_QUERY && coarse),
        media: query,
        removeEventListener: () => undefined,
      }) as unknown as MediaQueryList
  );
}

beforeEach(() => {
  frames = [];
  window.localStorage.clear();
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) =>
    frames.push(callback)
  );
  vi.stubGlobal("cancelAnimationFrame", () => undefined);
});

function hideValues(hidden: boolean) {
  act(() => {
    if (hidden) {
      window.localStorage.setItem("polaris-valores", "escondidos");
    } else {
      window.localStorage.removeItem("polaris-valores");
    }
    window.dispatchEvent(
      new StorageEvent("storage", { key: "polaris-valores" })
    );
  });
}

afterEach(() => {
  // the choice is kept by the module: only a mounted listener reads the storage again
  hideValues(false);
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Por categoria: a barra de cada linha", () => {
  it.each([
    ["no celular", { coarse: true, width: 360 }],
    ["com movimento reduzido", { reduced: true }],
  ])(
    "%s já aparece inteira, sem esperar quadro de animação",
    (_name, options) => {
      device(options);
      mount();
      expect(bars().map((bar) => bar.style.transform)).toEqual([
        "scaleX(1)",
        "scaleX(1)",
      ]);
    }
  );

  it("no computador começa recolhida e cresce até aparecer inteira", () => {
    device({});
    mount();
    const drawn = () => bars().map((bar) => bar.style.transform);
    expect(drawn()).toEqual(["scaleX(0)", "scaleX(0)"]);

    act(() => {
      while (frames.length > 0) {
        frames.shift()?.(0);
      }
    });
    expect(drawn()).toEqual(["scaleX(1)", "scaleX(1)"]);
  });

  it("tem o comprimento da linha em relação à maior", () => {
    device({ reduced: true });
    mount();
    expect(bars().map((bar) => bar.style.width)).toEqual(["100%", "33.28%"]);
  });
});

describe("Por categoria: com Esconder valores", () => {
  it("não escreve o valor de nenhuma linha e mantém a parte de cada uma", () => {
    device({ reduced: true });
    mount();
    expect(lines()[0]).toContain("1.500,50");

    hideValues(true);

    const [rent, freight] = lines();
    expect(rent).toContain("75%");
    expect(rent).toContain("valor escondido");
    expect(rent).not.toContain("1.500,50");
    expect(freight).toContain("25%");
    expect(freight).toContain("valor escondido");
    expect(freight).not.toContain("499,50");
  });
});

describe("Por categoria: o que muda depois da primeira leitura", () => {
  it("as categorias que chegam depois da lista fazem a linha filtrar a categoria", () => {
    device({ reduced: true });
    const view = mount([]);
    expect(screen.queryByRole("button")).toBeNull();

    view.showCategories();
    fireEvent.click(screen.getByRole("button", { name: PICK_RENT }));
    expect(view.onPick).toHaveBeenCalledWith(RENT);
  });

  it("uma nova divisão com o mesmo total troca as linhas", () => {
    device({ reduced: true });
    const view = mount();
    expect(lines()[0]).toContain("Aluguel75%");

    view.showSplit(split("200.00", "1800.00"));
    expect(lines()[0]).toContain("Frete90%");
    expect(lines()[0]).toContain("1.800,00");
    expect(lines()[1]).toContain("Aluguel10%");
    expect(lines()[1]).toContain("200,00");
  });
});
