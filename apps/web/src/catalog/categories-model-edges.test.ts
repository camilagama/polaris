import { describe, expect, it } from "vitest";
import { CHANGE_FAULT_UNKNOWN } from "../lib/rpc-error";
import {
  categoryErrorMessage,
  categoryNameCountLabel,
} from "./categories-model";

const busy = {
  code: "SERVICE_UNAVAILABLE",
  data: { reason: "server_busy" },
  status: 503,
};

describe("the counter of the category name at the limit", () => {
  it("still counts at exactly 100 characters and only complains at 101", () => {
    expect(categoryNameCountLabel("a".repeat(100))).toBe("100/100 caracteres");
    expect(categoryNameCountLabel("a".repeat(101))).toBe(
      "Limite de 100 caracteres excedido (101)."
    );
  });
});

describe("the 503 of the server when reading and when writing", () => {
  it("says a direct write may have been saved", () => {
    expect(categoryErrorMessage(busy, "create")).toBe(CHANGE_FAULT_UNKNOWN);
    expect(CHANGE_FAULT_UNKNOWN).toBe(
      "A alteração não foi confirmada. Pode ter sido salva: confira antes de repetir."
    );
  });

  it("never says it for the reading of the list", () => {
    const message = categoryErrorMessage(busy);
    expect(message).not.toBe(CHANGE_FAULT_UNKNOWN);
    expect(message).toBe(
      "As categorias estão temporariamente indisponíveis. Tente novamente."
    );
  });

  it("names the categories when the legal acceptance is missing on a read", () => {
    const refusal = {
      code: "FORBIDDEN",
      data: { reason: "legal_acceptance_required" },
      status: 403,
    };
    expect(categoryErrorMessage(refusal)).toBe(
      "Não foi possível carregar as categorias: falta aceitar os Termos de Uso e a Política de Privacidade."
    );
    expect(categoryErrorMessage(refusal, "create")).toBe(
      "Não foi feito: falta aceitar os Termos de Uso e a Política de Privacidade."
    );
  });
});
