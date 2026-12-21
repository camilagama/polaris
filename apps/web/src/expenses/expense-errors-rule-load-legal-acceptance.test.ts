import { describe, expect, it } from "vitest";
import { expenseErrorMessage } from "./expense-errors";

const missingAcceptance = Object.assign(new Error("Forbidden"), {
  code: "FORBIDDEN",
  data: {
    pending: [{ document: "terms", version: 1 }],
    reason: "legal_acceptance_required",
  },
  status: 403,
});

const MISSING = "falta aceitar os Termos de Uso e a Política de Privacidade.";

describe("a falta de aceite dos termos ao carregar as regras recorrentes", () => {
  it("diz que não foi possível carregar as regras, não as despesas", () => {
    expect(expenseErrorMessage(missingAcceptance, "rule-load")).toBe(
      `Não foi possível carregar as regras: ${MISSING}`
    );
  });

  it("diz que não foi possível carregar as despesas ao carregar a lista de despesas", () => {
    expect(expenseErrorMessage(missingAcceptance, "load")).toBe(
      `Não foi possível carregar as despesas: ${MISSING}`
    );
  });
});
