import { expect, it } from "vitest";
import { closeRefusal } from "./closure-model";

it("does not offer the closed-store link when the Terms refusal means the store was not closed", () => {
  const refusal = closeRefusal({
    code: "FORBIDDEN",
    data: {
      pending: [{ document: "terms", version: 1 }],
      reason: "legal_acceptance_required",
    },
    status: 403,
  });
  expect(refusal).toEqual({
    panelLink: false,
    text: "Não foi feito: falta aceitar os Termos de Uso e a Política de Privacidade.",
  });
});
