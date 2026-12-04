import { describe, expect, it } from "vitest";
import { normalizeSaleCustomerLinkCommand } from "./sale-customer-link";

describe("the version a sale customer link expects, at the edge", () => {
  it("takes exactly the highest PostgreSQL integer", () => {
    expect(
      normalizeSaleCustomerLinkCommand({
        action: "unassign",
        expectedVersion: 2_147_483_647,
        saleId: "0d7c2c5a-8f04-4f8d-89af-2d2f70ab5e38",
      }).expectedVersion
    ).toBe(2_147_483_647);
  });
});
