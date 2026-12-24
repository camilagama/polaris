import { describe, expect, it } from "vitest";
import { listPriceSummary } from "./product-list-price";

const priced = (...prices: (string | null)[]) =>
  prices.map((listPrice) => ({ listPrice, sku: null, values: [] }));

describe("listPriceSummary", () => {
  it.each([
    ["um preço", priced("49.90"), "R$ 49,90"],
    ["todos iguais", priced("49.90", "49.90"), "R$ 49,90"],
    ["iguais e um sem preço", priced(null, "49.90"), "R$ 49,90"],
    ["preços diferentes", priced("79.90", "49.90"), "R$ 49,90 a R$ 79,90"],
    [
      "menor e maior só entre as que têm preço",
      priced("60.00", null, "79.90", "49.90"),
      "R$ 49,90 a R$ 79,90",
    ],
    ["nenhuma com preço", priced(null, null), "Sem preço"],
    ["preço zero é um preço", priced("0.00"), "R$ 0,00"],
    [
      "ordem pelo valor, não pelo texto",
      priced("100.00", "9.00"),
      "R$ 9,00 a R$ 100,00",
    ],
    [
      "um centavo de diferença acima do que um número guarda",
      priced("999999999999999999.99", "999999999999999999.98"),
      "R$ 999.999.999.999.999.999,98 a R$ 999.999.999.999.999.999,99",
    ],
  ])("%s", (_label, variants, text) => {
    expect(listPriceSummary(variants)?.replaceAll("\u00a0", " ")).toBe(text);
  });

  it.each([
    ["a resposta não trouxe as variantes", undefined],
    ["a leitura veio sem nenhuma variante", []],
  ])("não escreve nada quando %s", (_label, variants) => {
    expect(listPriceSummary(variants)).toBeNull();
  });
});
