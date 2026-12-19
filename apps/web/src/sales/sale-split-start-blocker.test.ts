import { describe, expect, it } from "vitest";
import { splitStartBlocker } from "./sale-split-model";

/** When "Dividir pagamento" is off for the total of the sale. The totals are written by hand. */
const EMPTY_REASON = "Adicione um item para dividir o\u00a0pagamento.";

describe("the total that leaves Dividir pagamento off", () => {
  it("is any amount below zero, even one under a real", () => {
    expect(splitStartBlocker("-0.50")).toBe(EMPTY_REASON);
  });
});
