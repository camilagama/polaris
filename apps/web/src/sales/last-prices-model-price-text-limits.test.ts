import { describe, expect, it } from "vitest";
import { lastPricesKey, readLastPrices } from "./last-prices-model";

const VALID = "49.90";

function remembered(price: string, field: "charged" | "listed" = "charged") {
  const stored = JSON.stringify({
    "variant-1": {
      charged: VALID,
      listed: VALID,
      on: "2026-10-13",
      [field]: price,
    },
  });
  const storage = {
    getItem: (key: string) => (key === lastPricesKey("org-1") ? stored : null),
    removeItem: () => undefined,
    setItem: () => undefined,
  };
  return readLastPrices(storage, "org-1");
}

describe("which stored price texts are remembered", () => {
  it("keeps a price of 18 integer digits and drops one of 19", () => {
    expect(remembered("1".repeat(18))).toHaveProperty("variant-1");
    expect(remembered("1".repeat(19))).toEqual({});
    expect(remembered("1".repeat(19), "listed")).toEqual({});
  });

  it("keeps a price of 6 decimals and drops one of 7", () => {
    expect(remembered("49.123456")).toHaveProperty("variant-1");
    expect(remembered("49.1234567")).toEqual({});
    expect(remembered("49.1234567", "listed")).toEqual({});
  });
});
