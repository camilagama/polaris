import { OWNER_MAX_RETROACTIVE_DAYS } from "@polaris/domain/sales/sale-dates";
import { describe, expect, it } from "vitest";
import { mapSaleSubmitError, SALE_DATE_HINT } from "./sale-form-model";

describe("o limite retroativo dito na tela é o do domínio", () => {
  it("a dica sob o campo de data diz o limite do domínio", () => {
    expect(SALE_DATE_HINT).toContain(
      `até ${OWNER_MAX_RETROACTIVE_DAYS} dias atrás`
    );
  });

  it("a recusa por data antiga diz o limite do domínio", () => {
    const failure = mapSaleSubmitError(
      { code: "BAD_REQUEST", data: { reason: "sale_occurred_too_old" } },
      []
    );

    expect(failure.message).toContain(
      `limite retroativo de ${OWNER_MAX_RETROACTIVE_DAYS} dias`
    );
  });
});
