import { describe, expect, it } from "vitest";
import { polarisContract } from "./index";

const { inputSchema, outputSchema } = polarisContract.product.list["~orpc"];
const AT = "2026-10-14T12:00:00.000Z";
const product = {
  archivedAt: null,
  categoryId: null,
  createdAt: AT,
  deletedAt: null,
  description: null,
  id: "0199c2d0-0000-7000-8000-000000000001",
  name: "Camiseta",
  organizationId: "org-1",
  status: "active",
  updatedAt: AT,
  version: 3,
};
const listed = async (row: Record<string, unknown>) =>
  await outputSchema?.["~standard"].validate({ products: [row] });

describe("variants of a product in the list", () => {
  it("is optional: an answer of the previous Worker still parses and gains no field", async () => {
    const answer = await listed(product);
    expect(answer).toEqual({ value: { products: [product] } });
  });

  it("carries the price, the SKU and the values, and nothing else a server might add", async () => {
    const variant = { listPrice: "49.90", sku: "A-1", values: ["Preta", "M"] };
    expect(
      await listed({
        ...product,
        variants: [{ ...variant, movingAverageCost: "12.000000" }],
      })
    ).toEqual({ value: { products: [{ ...product, variants: [variant] }] } });
  });

  it("refuses a price that is not whole reais and two decimals", async () => {
    expect(
      await listed({
        ...product,
        variants: [{ listPrice: "49.9", sku: null, values: [] }],
      })
    ).toHaveProperty("issues");
  });

  it("is asked with withVariants, which a request may leave out", async () => {
    const asked = async (extra: object) =>
      await inputSchema?.["~standard"].validate({
        organizationId: "org-1",
        ...extra,
      });
    expect(await asked({})).toEqual({
      value: { organizationId: "org-1", status: "active" },
    });
    expect(await asked({ withVariants: true })).toEqual({
      value: { organizationId: "org-1", status: "active", withVariants: true },
    });
  });
});
