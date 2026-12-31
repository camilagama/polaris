// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { useContext, useEffect } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { writeStored } from "../lib/list-return-storage";
import {
  type ProductsTitleAction,
  ProductsTitleContext,
  productsTitleLink,
} from "./products-title";

/** The chunk of the tab Produtos: it arrives once in this file, in the test that waits for it. */
const chunk = vi.hoisted(() => {
  let arrive: () => void = () => undefined;
  const arrived = new Promise<void>((resolve) => {
    arrive = resolve;
  });
  return { arrive: () => arrive(), arrived, ran: [] as string[] };
});

function StubProducts() {
  const title = useContext(ProductsTitleContext);
  useEffect(
    () =>
      title?.connect((action: ProductsTitleAction) => {
        chunk.ran.push(action);
      }),
    [title]
  );
  return <p>Lista de produtos</p>;
}

vi.mock("./products-page", async () => {
  await chunk.arrived;
  return { ProductsPage: StubProducts };
});
vi.mock("./categories-page", () => ({
  CategoriesPage: () => <p>Lista de categorias</p>,
}));

const button = (name: string) => screen.getByRole("button", { name });
const tab = (name: string) => screen.getByRole("tab", { name });

async function openScreen(address: string, prepare?: () => void) {
  window.history.replaceState(null, "", address);
  prepare?.();
  const { CatalogProductsScreen } = await import("./catalog-products-screen");
  render(<CatalogProductsScreen />);
}

afterEach(() => {
  cleanup();
  chunk.ran.length = 0;
  window.sessionStorage.clear();
  window.history.replaceState(null, "", "/");
});

/** What the list leaves in this entry of the history when the person goes out by one of its links. */
function leaveListOn(filter: string) {
  writeStored("saida-1", {
    filter,
    list: "products",
    organizationId: "loja-1",
    query: "",
    scrollY: 0,
    userId: "pessoa-1",
  });
  window.history.replaceState({ polarisListReturn: "saida-1" }, "");
}

describe("os botões do título antes de a aba Produtos chegar", () => {
  it.each([
    ["archived", "/products", 0],
    ["active", "/products?arquivados=1", 1],
  ])(
    "na volta a uma lista deixada em %s (%s) os botões já são os dela",
    async (filter, address, shown) => {
      await openScreen(address, () => leaveListOn(filter));
      expect(
        screen.queryAllByRole("button", { name: "Novo produto" })
      ).toHaveLength(shown);
    }
  );

  it("quem toca e vai a Categorias desiste: a volta não abre o diálogo; o toque de Categorias abre", async () => {
    await openScreen("/products");
    fireEvent.click(button("Importar planilha"));
    expect(button("Importar planilha").getAttribute("aria-busy")).toBe("true");
    fireEvent.click(tab("Categorias"));
    expect(button("Importar planilha").getAttribute("aria-busy")).toBeNull();
    await screen.findByText("Lista de categorias");
    fireEvent.click(tab("Produtos"));
    await act(async () => {
      chunk.arrive();
      await chunk.arrived;
    });
    await screen.findByText("Lista de produtos");
    expect(chunk.ran).toEqual([]);

    fireEvent.click(tab("Categorias"));
    await screen.findByText("Lista de categorias");
    const steps = window.history.length;
    fireEvent.click(button("Importar planilha"));
    await screen.findByText("Lista de produtos");
    await waitFor(() => expect(chunk.ran).toEqual(["import"]));
    expect(window.location.search).toBe("");
    expect(window.history.length).toBe(steps);
  });
});

describe("productsTitleLink", () => {
  it("guarda só o último pedido, entrega uma vez, e desligada volta a guardar", () => {
    const link = productsTitleLink();
    const run = vi.fn();
    link.ask("import");
    link.ask("new");
    expect(link.isWaiting()).toBe(true);
    const stop = link.connect(run);
    expect(run.mock.calls).toEqual([["new"]]);
    expect(link.isWaiting()).toBe(false);
    link.ask("import");
    expect(run).toHaveBeenLastCalledWith("import");
    stop();
    link.ask("new");
    expect(run).toHaveBeenCalledTimes(2);
    link.forget();
    expect(link.isWaiting()).toBe(false);
  });
});
