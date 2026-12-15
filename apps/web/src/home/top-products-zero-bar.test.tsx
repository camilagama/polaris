import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TopProductsBlock } from "./home-figures";

const product = (suffix: string, name: string, netSales: string) => ({
  coverAssetId: null,
  deleted: false,
  name,
  netSales,
  productId: `0199c2d0-0000-7000-8000-0000000000${suffix}`,
  quantity: 2,
});

const BAR_WIDTH = /data-top-bar="" style="width:(\d+)%"/g;

const barWidths = (products: ReturnType<typeof product>[]) =>
  [
    ...renderToStaticMarkup(
      <TopProductsBlock products={products} salesCount={9} />
    ).matchAll(BAR_WIDTH),
  ].map((match) => Number(match[1]));

describe("Mais vendidos: a barra de cada produto", () => {
  it("é proporcional à venda líquida do primeiro, em percentual inteiro", () => {
    expect(
      barWidths([
        product("b1", "Camiseta", "30.00"),
        product("b2", "Meia", "10.00"),
      ])
    ).toEqual([100, 33]);
  });

  it("fica vazia (0%) para o produto cuja venda líquida é R$ 0,00, como um brinde", () => {
    expect(
      barWidths([
        product("b1", "Camiseta", "30.00"),
        product("b2", "Brinde", "0.00"),
        product("b3", "Meia", "10.00"),
      ])
    ).toEqual([100, 0, 33]);
  });
});
