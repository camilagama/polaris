import { describe, expect, it } from "vitest";
import { productDeleteRefusal, productErrorMessage } from "./product-errors";

/** What the dialog of Excluir produto says of the refusals that are not about the stock. */
const NOW = new Date("2026-11-12T15:00:00-03:00");
const TEXT_INVALID =
  "Confira o nome (até 200 caracteres) e a descrição (até 5.000): um deles não é válido.";
const NOT_DELETED = "O produto não foi excluído. Tente novamente.";
const NOT_CHANGED = "O produto não foi alterado. Tente novamente.";
const LIST_NOT_LOADED =
  "Não foi possível carregar os produtos. Tente novamente.";
const CHANGED_ELSEWHERE_GENERIC =
  "O produto mudou em outro lugar. Atualize a lista e tente novamente.";
const CHANGE_FAULT_UNKNOWN =
  "A alteração não foi confirmada. Pode ter sido salva: confira antes de repetir.";

const failure = (code: string, data?: Record<string, unknown>) =>
  Object.assign(new Error(code), { code, ...(data ? { data } : {}) });

describe("a refusal of the delete of a product", () => {
  it("with no answer from the server rereads the list and never sends to the stock", () => {
    expect(
      productDeleteRefusal(
        new TypeError("Failed to fetch"),
        "Jaqueta",
        null,
        NOW
      )
    ).toEqual({ reread: true, text: CHANGE_FAULT_UNKNOWN, toStock: false });
  });

  it("with an answer nobody named rereads the list, says the generic text and does not send to the stock", () => {
    const error = failure("BAD_REQUEST");

    expect(productDeleteRefusal(error, "Jaqueta", null, NOW)).toEqual({
      reread: true,
      text: NOT_DELETED,
      toStock: false,
    });
    expect(productErrorMessage(error, "delete")).toBe(NOT_DELETED);
  });

  it("is not a change in another device when the conflict has a reason nobody named", () => {
    const refused = productDeleteRefusal(
      failure("CONFLICT", { reason: "product_other" }),
      "Jaqueta",
      null,
      NOW
    );

    expect(refused.text).toBe(CHANGED_ELSEWHERE_GENERIC);
  });

  it("is not that either when the reason is the one of a change but the code is not a conflict", () => {
    const refused = productDeleteRefusal(
      failure("BAD_REQUEST", { reason: "product_version_conflict" }),
      "Jaqueta",
      null,
      NOW
    );

    expect(refused.text).toBe(NOT_DELETED);
  });

  it("says daqui a pouco when the wait of the server is not a finite number", () => {
    for (const retryAfterSeconds of [Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(
        productDeleteRefusal(
          failure("TOO_MANY_REQUESTS", {
            reason: "product_delete_rate_limited",
            retryAfterSeconds,
          }),
          "Jaqueta",
          null,
          NOW
        )
      ).toEqual({
        reread: false,
        text: "Você excluiu muitos produtos agora. Tente novamente daqui a pouco.",
        toStock: false,
      });
    }
  });
});

describe("a BAD_REQUEST of a product call", () => {
  it("says the product was not changed on archive and restore, never the name", () => {
    for (const action of ["archive", "restore"] as const) {
      expect(productErrorMessage(failure("BAD_REQUEST"), action)).toBe(
        NOT_CHANGED
      );
    }
  });

  it("blames the name and the description, without a reason, only on the registration and the edit", () => {
    for (const action of ["create", "update"] as const) {
      expect(productErrorMessage(failure("BAD_REQUEST"), action)).toBe(
        TEXT_INVALID
      );
    }
  });

  it("says the list could not be read when there is no action", () => {
    expect(productErrorMessage(failure("BAD_REQUEST"))).toBe(LIST_NOT_LOADED);
  });
});
