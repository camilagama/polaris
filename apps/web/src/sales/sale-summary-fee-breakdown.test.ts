import type { SalePaymentFeeSnapshot } from "@polaris/domain/sales/payment-profile";
import { describe, expect, it } from "vitest";
import { describeFee } from "./sale-form-model";

const percentageOnly: SalePaymentFeeSnapshot = {
  amount: "2.99",
  fixedAmount: null,
  mode: "percentage",
  percentage: "2.99",
};
const fixedAndPercentage: SalePaymentFeeSnapshot = {
  amount: "3.49",
  fixedAmount: "0.50",
  mode: "fixed_and_percentage",
  percentage: "2.99",
};
const fixedOnly: SalePaymentFeeSnapshot = {
  amount: "0.50",
  fixedAmount: "0.50",
  mode: "fixed",
  percentage: null,
};

describe("a taxa com porcentagem separa o valor da fórmula, com ou sem divisão", () => {
  it("a venda sem divisão (sem base) tem breakdown com o valor e a fórmula", () => {
    expect(describeFee(fixedAndPercentage).breakdown).toEqual({
      amount: "R$ 3,49",
      formula: "R$ 0,50 + 2,99% do total devido",
    });
    expect(describeFee(percentageOnly).breakdown).toEqual({
      amount: "R$ 2,99",
      formula: "2,99% do total devido",
    });
  });

  it("a parte de uma venda dividida (com base) segue com breakdown", () => {
    expect(describeFee(fixedAndPercentage, "da parte").breakdown).toEqual({
      amount: "R$ 3,49",
      formula: "R$ 0,50 + 2,99% da parte",
    });
  });

  it("a taxa só com valor fixo não tem breakdown, com ou sem base", () => {
    expect(describeFee(fixedOnly).breakdown).toBeUndefined();
    expect(describeFee(fixedOnly, "da parte").breakdown).toBeUndefined();
  });

  it("o texto corrido não muda", () => {
    expect(describeFee(fixedAndPercentage).text).toBe(
      "R$ 3,49 (R$ 0,50 + 2,99% do total devido)"
    );
  });
});
