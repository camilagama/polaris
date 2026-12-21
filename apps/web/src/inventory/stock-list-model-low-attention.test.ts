import { describe, expect, it } from "vitest";
import {
  readStockLinkFilters,
  stockAttentionLinks,
  stockAttentionRequest,
  type VariantCount,
} from "./stock-list-model";

const page = (count: number, more = false): VariantCount => ({ count, more });
const ORGANIZATION_ID = "0199c2d0-0000-7000-8000-00000000a001";

const texts = (links: readonly { text: string }[]) =>
  links.map(({ text }) => text);

describe("stockAttentionLinks com o saldo baixo", () => {
  it("1 baixo sozinho diz o substantivo, no singular", () => {
    expect(
      texts(
        stockAttentionLinks({
          lowStock: page(1),
          unknownCost: page(0),
          withoutStock: page(0),
        })
      )
    ).toEqual(["1 variante com saldo baixo"]);
  });

  it("3 baixo depois de sem saldo não repete o substantivo", () => {
    expect(
      texts(
        stockAttentionLinks({
          lowStock: page(3),
          unknownCost: page(0),
          withoutStock: page(2),
        })
      )
    ).toEqual(["2 variantes sem saldo", "3 com saldo baixo"]);
  });

  it("fica entre sem saldo e sem custo, e o substantivo é só do primeiro", () => {
    const links = stockAttentionLinks({
      lowStock: page(3),
      unknownCost: page(4),
      withoutStock: page(2),
    });
    expect(links.map(({ id }) => id)).toEqual([
      "without-stock",
      "low-stock",
      "unknown-cost",
    ]);
    expect(texts(links)).toEqual([
      "2 variantes sem saldo",
      "3 com saldo baixo",
      "4 sem custo",
    ]);
  });

  it("dá o substantivo ao baixo quando ele é o primeiro e há sem custo depois", () => {
    expect(
      texts(
        stockAttentionLinks({
          lowStock: page(5),
          unknownCost: page(1),
          withoutStock: page(0),
        })
      )
    ).toEqual(["5 variantes com saldo baixo", "1 sem custo"]);
  });

  it("diz '100 ou mais' quando a página enche, com e sem substantivo", () => {
    expect(
      texts(
        stockAttentionLinks({
          lowStock: page(100, true),
          unknownCost: page(0),
          withoutStock: page(0),
        })
      )
    ).toEqual(["100 ou mais variantes com saldo baixo"]);
    expect(
      texts(
        stockAttentionLinks({
          lowStock: page(100, true),
          unknownCost: page(0),
          withoutStock: page(1),
        })
      )
    ).toEqual(["1 variante sem saldo", "100 ou mais com saldo baixo"]);
  });

  it("não tem link de baixo com zero, nem quando o aviso está desligado (sem a leitura)", () => {
    expect(
      texts(
        stockAttentionLinks({
          lowStock: page(0),
          unknownCost: page(1),
          withoutStock: page(1),
        })
      )
    ).toEqual(["1 variante sem saldo", "1 sem custo"]);
    expect(
      stockAttentionLinks({ unknownCost: page(0), withoutStock: page(0) })
    ).toEqual([]);
  });

  it("o endereço do link é o da lista Baixo, e com o aviso ligado ele abre esse filtro", () => {
    const [link] = stockAttentionLinks({
      lowStock: page(2),
      unknownCost: page(0),
      withoutStock: page(0),
    });
    expect(link?.href).toBe("/inventory?filtro=saldo-baixo");
    const { search } = new URL(link?.href ?? "", "http://x");
    expect(readStockLinkFilters(search, 3)).toEqual({
      stock: "low",
      unknownCost: false,
    });
    expect(readStockLinkFilters(search, null)).toEqual({
      stock: "all",
      unknownCost: false,
    });
  });
});

describe("stockAttentionRequest do saldo baixo", () => {
  it("lê uma página de produtos ativos pelo filtro baixo, o mesmo da lista", () => {
    expect(stockAttentionRequest(ORGANIZATION_ID, "low-stock")).toEqual({
      limit: 100,
      organizationId: ORGANIZATION_ID,
      productStatus: "active",
      stock: "low",
    });
  });

  it("as leituras que já existiam seguem como eram", () => {
    expect(stockAttentionRequest(ORGANIZATION_ID, "without-stock")).toEqual({
      limit: 100,
      organizationId: ORGANIZATION_ID,
      productStatus: "active",
      stock: "without_stock",
    });
    expect(stockAttentionRequest(ORGANIZATION_ID, "unknown-cost")).toEqual({
      cost: "unknown",
      limit: 100,
      organizationId: ORGANIZATION_ID,
      productStatus: "active",
    });
  });
});
