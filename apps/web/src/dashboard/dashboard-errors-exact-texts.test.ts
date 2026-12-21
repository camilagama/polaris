import { describe, expect, it } from "vitest";
import { periodSummaryErrorMessage } from "./dashboard-errors";

describe("periodSummaryErrorMessage: frases inteiras", () => {
  it("FORBIDDEN diz que a conta não tem acesso ao resultado desta loja", () => {
    expect(periodSummaryErrorMessage({ code: "FORBIDDEN" })).toBe(
      "Sua conta não tem acesso ao resultado desta loja."
    );
  });

  it("SERVICE_UNAVAILABLE diz que o resultado está indisponível e convida a tentar de novo", () => {
    expect(periodSummaryErrorMessage({ code: "SERVICE_UNAVAILABLE" })).toBe(
      "O resultado está temporariamente indisponível. Tente novamente."
    );
  });
});
