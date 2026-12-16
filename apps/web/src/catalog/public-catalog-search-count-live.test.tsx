// @vitest-environment happy-dom
import type { ProductReadModel } from "@polaris/contracts";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ProductsCard } from "./public-catalog-panels";

const none = () => undefined;
const COUNT = "1 de 2 produtos";

function product(id: string, name: string): ProductReadModel {
  return { id, name } as ProductReadModel;
}

function card(products: ProductReadModel[]) {
  return (
    <ProductsCard
      feedback={{ error: null, notice: null }}
      onChange={none}
      online
      pending={false}
      planBlocks={false}
      products={products}
      shown={new Set(products.map((item) => item.id))}
    />
  );
}

function renderTwo() {
  return render(card([product("a", "Calça jeans"), product("b", "Camiseta")]));
}

function search(value: string) {
  fireEvent.change(screen.getByRole("searchbox", { name: "Buscar produto" }), {
    target: { value },
  });
}

function countRegion(container: HTMLElement): HTMLElement {
  const regions = container.querySelectorAll<HTMLElement>(
    "p[aria-live='polite']"
  );
  expect(regions).toHaveLength(1);
  return regions[0] as HTMLElement;
}

describe("a contagem da busca do bloco Produtos do catálogo", () => {
  afterEach(cleanup);

  it("a região existe vazia antes de digitar, o mesmo nó recebe a contagem, volta a ficar vazio e some sem produtos", () => {
    const { container, rerender } = renderTwo();
    const region = countRegion(container);
    expect(region.textContent).toBe("");
    expect(region.className).toContain("empty:absolute");

    search("calça");
    expect(countRegion(container)).toBe(region);
    expect(region.textContent).toContain(COUNT);

    search("");
    expect(countRegion(container)).toBe(region);
    expect(region.textContent).toBe("");

    rerender(card([]));
    expect(container.querySelector("p[aria-live]")).toBeNull();
  });

  it("de sem resultado para com resultado, a contagem entra no mesmo nó", () => {
    const { container } = renderTwo();
    const region = countRegion(container);

    search("tenis");
    expect(countRegion(container)).toBe(region);
    expect(region.textContent).toBe("");
    expect(screen.getByText("Nenhum produto com “tenis”.")).toBeTruthy();

    search("calça");
    expect(countRegion(container)).toBe(region);
    expect(region.textContent).toContain(COUNT);
    expect(screen.queryByText("Nenhum produto com “tenis”.")).toBeNull();
  });

  it("sem resultado, só a frase do status fala, e a região viva fica vazia", () => {
    const { container } = renderTwo();
    search("tenis");
    expect(countRegion(container).textContent).toBe("");
    const spoken = screen
      .getAllByRole("status")
      .filter((node) => node.textContent !== "");
    expect(spoken).toHaveLength(1);
    expect(
      screen.getByText("Nenhum produto com “tenis”.").getAttribute("role")
    ).toBe("status");
  });
});
