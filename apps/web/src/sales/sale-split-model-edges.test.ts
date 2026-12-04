import { describe, expect, it } from "vitest";
import {
  centsOfMoney,
  fieldTextOfCents,
  moneyOfCents,
  restOfTotal,
  splitBalance,
} from "./sale-split-model";

describe("the edges of the split of a payment", () => {
  it("writes zero cents as 0.00 and 0,00, without a minus sign", () => {
    expect(moneyOfCents(0n)).toBe("0.00");
    expect(fieldTextOfCents(0n)).toBe("0,00");
    expect(fieldTextOfCents(restOfTotal(10000n, 10000n))).toBe("0,00");
  });

  it("offers no way to take part 2 out when the first part already closes the total", () => {
    const balance = splitBalance({
      first: centsOfMoney("100.00"),
      methods: ["pix", "pix"],
      second: centsOfMoney("50.00"),
      total: centsOfMoney("100.00"),
    });
    expect(balance.kind).toBe("over");
    expect(balance.difference).toBe(5000n);
    expect(balance.text).toBe("Passou R$ 50,00");
    expect(balance.action).toBeNull();
  });
});
