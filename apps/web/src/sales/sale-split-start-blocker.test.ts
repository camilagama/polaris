import { describe, expect, it } from "vitest";
import { splitStartBlocker } from "./sale-split-model";

/** When "Dividir pagamento" is off for the total of the sale. The totals are written by hand. */
const EMPTY_REASON = "Adicione um item para dividir o pagamento.";

describe("the total that leaves Dividir pagamento off", () => {
  it("is no total, zero and any amount below zero, even one under a real", () => {
    for (const total of [null, "0.00", "-5.00", "-0.50"]) {
      expect(splitStartBlocker(total), String(total)).toBe(EMPTY_REASON);
    }
  });
});
