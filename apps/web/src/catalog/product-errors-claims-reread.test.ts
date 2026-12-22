import { describe, expect, it } from "vitest";
import { productErrorClaimsReread } from "./product-errors";

const refusal = (code: string) => Object.assign(new Error(code), { code });

describe("productErrorClaimsReread", () => {
  it("só o CONFLICT de arquivar ou restaurar afirma que a lista foi lida de novo", () => {
    expect(productErrorClaimsReread(refusal("CONFLICT"), "archive")).toBe(true);
    expect(productErrorClaimsReread(refusal("CONFLICT"), "restore")).toBe(true);
  });

  it("CONFLICT de cadastro, edição, exclusão ou leitura não afirma", () => {
    for (const action of ["create", "update", "delete", undefined] as const) {
      expect(productErrorClaimsReread(refusal("CONFLICT"), action)).toBe(false);
    }
  });

  it("falha que não é CONFLICT não afirma, mesmo ao arquivar ou restaurar", () => {
    for (const code of [
      "INTERNAL_SERVER_ERROR",
      "SERVICE_UNAVAILABLE",
      "FORBIDDEN",
      "NOT_FOUND",
    ]) {
      expect(productErrorClaimsReread(refusal(code), "archive")).toBe(false);
      expect(productErrorClaimsReread(refusal(code), "restore")).toBe(false);
    }
    expect(productErrorClaimsReread(new Error("sem código"), "archive")).toBe(
      false
    );
  });
});
