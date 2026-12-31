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
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProductsTitleAction } from "./products-title";

/** The chunk of the tab Produtos: each test holds its download and says whether it arrives. */
const chunk = vi.hoisted(() => ({
  arrive: (): void => undefined,
  fail: (): void => undefined,
  ran: [] as string[],
  waiting: Promise.resolve(),
}));

function holdDownload() {
  chunk.waiting = new Promise<void>((resolve, reject) => {
    chunk.arrive = resolve;
    chunk.fail = () => reject(new TypeError("the chunk did not load"));
  });
}

async function openScreen(address: string) {
  // a module graph of its own: `React.lazy` keeps what the download of an earlier test answered
  vi.resetModules();
  vi.doMock("./products-page", async () => {
    const { ProductsTitleContext } = await import("./products-title");
    await chunk.waiting;
    return {
      ProductsPage: () => {
        const title = useContext(ProductsTitleContext);
        useEffect(
          () =>
            title?.connect((action: ProductsTitleAction) => {
              chunk.ran.push(action);
            }),
          [title]
        );
        return <p>Lista de produtos</p>;
      },
    };
  });
  vi.doMock("./categories-page", () => ({
    CategoriesPage: () => <p>Lista de categorias</p>,
  }));
  window.history.replaceState(null, "", address);
  const { CatalogProductsScreen } = await import("./catalog-products-screen");
  render(<CatalogProductsScreen />);
}

const button = (name: string) => screen.getByRole("button", { name });
const tab = (name: string) => screen.getByRole("tab", { name });
const busy = () => button("Importar planilha").getAttribute("aria-busy");
const failureScreen = () => screen.findByText("Esta tela não abriu");

async function download(answer: "arrive" | "fail") {
  await act(async () => {
    chunk[answer]();
    await chunk.waiting.catch(() => undefined);
  });
}

/** "Tentar novamente", with the chunk arriving this time: what waited would run as the tab connects. */
async function retryAndArrive() {
  holdDownload();
  fireEvent.click(button("Tentar novamente"));
  await download("arrive");
  await screen.findByText("Lista de produtos");
}

beforeEach(() => {
  holdDownload();
  chunk.ran.length = 0;
  // React and the error boundary report the failed download this file provokes
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.sessionStorage.clear();
  window.history.replaceState(null, "", "/");
});

describe.each(["Importar planilha", "Novo produto"])(
  "%s com a aba Produtos que não baixa",
  { timeout: 30_000 },
  (name) => {
    it("esquece o pedido feito de Categorias: para de girar, e a volta da aba não abre nada", async () => {
      await openScreen("/products");
      fireEvent.click(tab("Categorias"));
      await screen.findByText("Lista de categorias");
      fireEvent.click(button(name));

      await download("fail");
      await failureScreen();

      expect(busy()).toBeNull();
      await retryAndArrive();
      expect(chunk.ran).toEqual([]);
    });

    it("tocado com a tela de falha na aba, não fica guardado", async () => {
      await openScreen("/products");
      await download("fail");
      await failureScreen();

      fireEvent.click(button(name));

      expect(busy()).toBeNull();
      await retryAndArrive();
      expect(chunk.ran).toEqual([]);
    });

    it("tocado de Categorias depois da falha, não fica guardado", async () => {
      await openScreen("/products");
      await download("fail");
      await failureScreen();
      fireEvent.click(tab("Categorias"));
      await screen.findByText("Lista de categorias");

      fireEvent.click(button(name));
      await failureScreen();

      expect(busy()).toBeNull();
      await retryAndArrive();
      expect(chunk.ran).toEqual([]);
    });

    it("com a aba aberta na segunda tentativa, o toque seguinte funciona", async () => {
      await openScreen("/products");
      await download("fail");
      await failureScreen();
      await retryAndArrive();

      fireEvent.click(button(name));

      await waitFor(() => expect(chunk.ran).toHaveLength(1));
    });

    it("tocado enquanto a segunda tentativa baixa, roda quando a aba chega", async () => {
      await openScreen("/products");
      await download("fail");
      await failureScreen();
      holdDownload();
      fireEvent.click(button("Tentar novamente"));

      fireEvent.click(button(name));
      await download("arrive");

      await waitFor(() => expect(chunk.ran).toHaveLength(1));
    });
  }
);
