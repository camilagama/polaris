import { describe, expect, it } from "vitest";
import { parseMoneyInput, shiftMonth } from "./expense-model";

/**
 * Edges of the expense helpers the screen reads: an amount whose whole part and decimals are the same number is still
 * an amount, and the month grid reaches 9999-12 and the year 0. The amounts and months are written by hand.
 */
function accepted(raw: string): string | null {
  const result = parseMoneyInput(raw);
  return result.ok ? result.value : null;
}

describe("an amount whose whole part and decimals are the same number", () => {
  it("is read as the amount it is", () => {
    expect(accepted("5,5")).toBe("5.50");
    expect(accepted("12,12")).toBe("12.12");
  });
});

describe("the month grid at the edges of the calendar", () => {
  it("reaches the last month of 9999 and the last month of the year 0", () => {
    expect(shiftMonth("9999-11", 1)).toBe("9999-12");
    expect(shiftMonth("0001-01", -1)).toBe("0000-12");
  });
});
