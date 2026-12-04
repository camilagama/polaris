import { describe, expect, it } from "vitest";
import { MAX_INVENTORY_QUANTITY } from "../inventory/inventory";
import { InvalidMoneyError, Money } from "./money";

describe("the edges of money", () => {
  it("reads a text of exactly 64 characters, and refuses one of 65", () => {
    const sixtyFour = `${"0".repeat(60)}1.00`;
    expect(sixtyFour).toHaveLength(64);
    expect(Money.from(sixtyFour).toString()).toBe("1.00");
    expect(() => Money.from(`0${sixtyFour}`)).toThrow(InvalidMoneyError);
  });

  it("multiplies by exactly the maximum quantity", () => {
    expect(
      Money.from("0.01").multiplyByQuantity(MAX_INVENTORY_QUANTITY).toString()
    ).toBe("21474836.47");
  });
});
