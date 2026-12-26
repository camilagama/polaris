import { describe, expect, it } from "vitest";
import { readStockEntryRequest, stockEntryHref } from "./stock-entry-link";

const variantId = "0199c2d0-0000-7000-8000-000000000002";

const originOf = (search: string) => readStockEntryRequest(search)?.fromSale;

describe("a origem do pedido de entrada", () => {
  it("o endereço que a venda escreve diz que veio da venda", () => {
    for (const href of [
      stockEntryHref(variantId),
      stockEntryHref(variantId, 3),
    ]) {
      expect(originOf(href.slice(href.indexOf("?")))).toBe(true);
    }
  });

  it.each([
    "",
    "&de=",
    "&de=Venda",
    "&de=venda%20",
    "&de=vendas",
    "&de=inicio",
    "&de=%2Fsales",
    "&de=%2F%2Fexample.com",
    "&de=javascript%3Aalert(1)",
    "&De=venda",
  ])("só o valor exato liga a origem: '%s'", (from) => {
    expect(originOf(`?entrada=${variantId}${from}`)).toBeUndefined();
  });

  it("sem pedido de entrada não há origem", () => {
    expect(readStockEntryRequest("?de=venda")).toBeNull();
  });
});
