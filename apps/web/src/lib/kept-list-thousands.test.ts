import { describe, expect, it } from "vitest";
import { keptList } from "../subscription/subscription-model";

describe("keptList", () => {
  it("writes the thousands separator from 1.000 on", () => {
    expect(keptList({ historyMonths: 14, products: 26, sales: 1101 })).toBe(
      "1.101 vendas, 26 produtos e 14 meses de histórico"
    );
  });

  it("keeps the sentence below 1.000 as it was", () => {
    expect(keptList({ historyMonths: 3, products: 18, sales: 47 })).toBe(
      "47 vendas, 18 produtos e 3 meses de histórico"
    );
  });

  it("keeps the singular for 1 and leaves out a part at 0", () => {
    expect(keptList({ historyMonths: 0, products: 0, sales: 1 })).toBe(
      "1 venda"
    );
  });

  it("is null when all three are 0", () => {
    expect(keptList({ historyMonths: 0, products: 0, sales: 0 })).toBeNull();
  });
});
