import { describe, expect, it } from "vitest";
import {
  partMessages,
  SINGLE_PAYMENT_HELP,
  SPLIT_PAYMENT_HELP,
} from "./sale-split-model";

describe("the zero-amount sentence of each part", () => {
  it("says its own sentence for the sale paid in one go, part 1 and part 2", () => {
    const single = partMessages(null).amountNotPositive;
    const first = partMessages(1).amountNotPositive;
    const second = partMessages(2).amountNotPositive;

    expect(single).toBe("O valor do pagamento deve ser maior que zero.");
    expect(first).toBe("O valor da parte 1 deve ser maior que zero.");
    expect(second).toBe("O valor da parte 2 deve ser maior que zero.");
    expect(single).not.toBe(first);
    expect(single).not.toBe(second);
    expect(partMessages(null).amountNotPositive).not.toBe(
      partMessages(null).amountEmpty
    );
  });
});

describe("the help of Pagamento in two parts", () => {
  it("says what each part has, differs from the help of one payment", () => {
    expect(SPLIT_PAYMENT_HELP).toBe(
      "Cada parte tem método, valor e forma de receber. As duas somam o total. O método não comprova o recebimento."
    );
    expect(SPLIT_PAYMENT_HELP).not.toBe(SINGLE_PAYMENT_HELP);
  });
});
