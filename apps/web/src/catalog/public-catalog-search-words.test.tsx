// @vitest-environment happy-dom
import type { ProductReadModel } from "@polaris/contracts";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProductsCard } from "./public-catalog-panels";

const RE_SWITCH = /^Mostrar (.+) no catálogo$/;

function variant(values: string[], sku: string | null = null) {
  return { listPrice: null, sku, values };
}

function product(
  id: string,
  name: string,
  variants?: ReturnType<typeof variant>[]
): ProductReadModel {
  return { id, name, ...(variants && { variants }) } as ProductReadModel;
}

const PRODUCTS = [
  product("jeans", "Calça jeans", [
    variant(["Azul", "38"], "CJ-AZ-38"),
    variant(["Preta", "42"], "CJ-PR-42"),
  ]),
  product("shirt", "Camiseta", [variant(["Verde"], "TS-VD")]),
  product("cap", "Boné aba reta"),
];

function renderCard(onChange = vi.fn(), shown = new Set<string>()) {
  render(
    <ProductsCard
      feedback={{ error: null, notice: null }}
      onChange={onChange}
      online
      pending={false}
      planBlocks={false}
      products={PRODUCTS}
      shown={shown}
    />
  );
  return onChange;
}

function search(value: string) {
  fireEvent.change(screen.getByRole("searchbox", { name: "Buscar produto" }), {
    target: { value },
  });
}

function foundNames() {
  return screen
    .queryAllByRole("switch")
    .map((toggle) => RE_SWITCH.exec(toggle.getAttribute("aria-label") ?? ""))
    .map((match) => match?.[1]);
}

describe("a busca do bloco Produtos do catálogo público é a de Produtos", () => {
  afterEach(cleanup);

  it.each([
    ["palavras fora de ordem", "jeans calça", "Calça jeans"],
    ["valor de variante", "preta", "Calça jeans"],
    ["nome e valor de variante", "calça 42", "Calça jeans"],
    ["SKU", "ts-vd", "Camiseta"],
    ["sem o acento e em maiúscula", "JEANS CALCA", "Calça jeans"],
    ["acento e maiúscula no que se digita", "VÉRDE", "Camiseta"],
    ["produto sem variantes, sem o acento", "BONE", "Boné aba reta"],
  ])("acha por %s", (_label, query, name) => {
    renderCard();
    search(query);
    expect(foundNames()).toEqual([name]);
  });

  it.each([
    ["palavras de variantes diferentes", "azul 42"],
    ["SKU de uma variante com o valor de outra", "cj-az-38 preta"],
  ])("não acha por %s", (_label, query) => {
    renderCard();
    search(query);
    expect(foundNames()).toEqual([]);
    expect(screen.getByText(`Nenhum produto com “${query}”.`)).toBeTruthy();
  });

  it("o SKU acha o produto e não aparece na linha", () => {
    renderCard();
    search("TS-VD");
    expect(screen.getByRole("listitem").textContent).not.toContain("TS-VD");
  });

  it("com a busca ligada, Mostrar todos envia todos os produtos fora do catálogo", () => {
    const onChange = renderCard(vi.fn(), new Set(["shirt"]));
    search("jeans calça");
    expect(foundNames()).toEqual(["Calça jeans"]);
    fireEvent.click(screen.getByRole("button", { name: "Mostrar todos" }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith(["jeans", "cap"], true);
  });
});
