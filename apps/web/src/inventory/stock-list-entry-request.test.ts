import { describe, expect, it } from "vitest";
import { stockEntryRequest } from "./stock-list-model";

describe("stockEntryRequest", () => {
  it("lê uma só variante, de qualquer situação de produto e com qualquer saldo", () => {
    expect(stockEntryRequest("org-1", "var-1")).toStrictEqual({
      limit: 1,
      organizationId: "org-1",
      productStatus: "all",
      stock: "all",
      variantIds: ["var-1"],
    });
  });

  it("leva a loja e a variante pedidas, não valores fixos", () => {
    const request = stockEntryRequest("org-2", "var-9");
    expect(request.organizationId).toBe("org-2");
    expect(request.variantIds).toStrictEqual(["var-9"]);
  });
});
