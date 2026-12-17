import { describe, expect, it } from "vitest";
import { mapCancelError } from "./sale-cancellation-model";
import { mapLinkError } from "./sale-customer-link-model";
import { SALE_NOT_FOUND_TEXT } from "./sale-form-model";
import { mapReturnError } from "./sale-return-model";

describe("sale not found without a known reason", () => {
  it.each([
    ["cancellation", mapCancelError],
    ["return", mapReturnError],
  ])("%s says where to find the sale and still reads it again", (_, map) => {
    const failure = map({ code: "NOT_FOUND" });
    expect(failure.message).toBe(SALE_NOT_FOUND_TEXT);
    expect(failure.reloadDetail).toBe(true);
    expect(failure.unknownOutcome).toBe(false);
    expect(failure.reason).toBeNull();
  });

  it.each([
    ["cancellation", mapCancelError],
    ["return", mapReturnError],
  ])("%s with an unknown reason falls back to the same sentence", (_, map) => {
    const failure = map({ code: "NOT_FOUND", data: { reason: "other" } });
    expect(failure.message).toBe(SALE_NOT_FOUND_TEXT);
    expect(failure.reloadDetail).toBe(true);
  });

  it("customer link says what to do and reloads the link and the customers", () => {
    expect(mapLinkError({ code: "NOT_FOUND" })).toEqual({
      message:
        "A venda ou o cliente não foi encontrado nesta loja. Escolha outro cliente ou abra a venda pelo Histórico.",
      reason: null,
      reloadCustomers: true,
      reloadLink: true,
    });
  });

  it("customer link refusal with its reason shares the sentence of the plain bad request", () => {
    const plain = mapLinkError({ code: "BAD_REQUEST" });
    const refined = mapLinkError({
      code: "BAD_REQUEST",
      data: { reason: "invalid_sale_customer_link" },
    });
    expect(refined.message).toBe(plain.message);
    expect(refined.message).toBe(
      "O Polaris recusou os dados do pedido. Revise e tente novamente."
    );
    expect(refined.reloadCustomers).toBe(false);
    expect(refined.reloadLink).toBe(false);
  });
});
