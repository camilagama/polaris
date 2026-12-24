import type {
  LocalProductReadModel,
  LocalVariantReadModel,
} from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import { listLocalProducts } from "./local-products";

const AT = "2026-10-14T12:00:00.000Z";
const productRow = (
  id: string,
  extra: Partial<LocalProductReadModel> = {}
): LocalProductReadModel => ({
  archivedAt: null,
  categoryId: null,
  deletedAt: null,
  description: null,
  id,
  name: id,
  updatedAt: AT,
  version: 1,
  ...extra,
});
const variantRow = (
  productId: string,
  extra: Partial<LocalVariantReadModel> = {}
): LocalVariantReadModel => ({
  id: `${productId}-v`,
  isDefault: true,
  listPrice: null,
  position: null,
  productId,
  sku: null,
  values: [],
  ...extra,
});

describe("listLocalProducts com as variantes do aparelho", () => {
  it("cada produto leva o preço, o SKU e os valores das próprias variantes, em Ativos e em Arquivados", () => {
    const rows = [productRow("a"), productRow("b", { archivedAt: AT })];
    const variants = [
      variantRow("a", {
        listPrice: "49.90",
        sku: "A-1",
        values: [{ optionName: "Cor", optionValueName: "Preta" }],
      }),
      variantRow("b", { listPrice: "10.00" }),
      variantRow("a", { listPrice: "79.90" }),
    ];
    expect(
      listLocalProducts(rows, "org", "active", variants).map(
        (product) => product.variants
      )
    ).toEqual([
      [
        { listPrice: "49.90", sku: "A-1", values: ["Preta"] },
        { listPrice: "79.90", sku: null, values: [] },
      ],
    ]);
    expect(
      listLocalProducts(rows, "org", "archived", variants).map(
        (product) => product.variants
      )
    ).toEqual([[{ listPrice: "10.00", sku: null, values: [] }]]);
  });

  it("um produto sem variante no aparelho sai sem o campo: preço não lido não é produto sem preço", () => {
    const [product] = listLocalProducts([productRow("a")], "org", "active", [
      variantRow("outro", { listPrice: "10.00" }),
    ]);
    expect(product).not.toHaveProperty("variants");
  });
});
