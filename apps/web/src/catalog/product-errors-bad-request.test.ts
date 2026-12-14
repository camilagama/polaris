import { describe, expect, it } from "vitest";
import { productErrorMessage } from "./product-errors";

const NAME_WORD = /nome/i;
const DESCRIPTION_WORD = /descrição/i;

const refusal = (reason?: string) =>
  Object.assign(new Error("BAD_REQUEST"), {
    code: "BAD_REQUEST",
    ...(reason ? { data: { reason } } : {}),
  });

describe("BAD_REQUEST do cadastro e da edição de produto", () => {
  it("invalid_product_description fala da descrição e do limite, nunca do nome", () => {
    for (const action of ["create", "update"] as const) {
      const text = productErrorMessage(
        refusal("invalid_product_description"),
        action
      );
      expect(text).toContain("descrição");
      expect(text).toContain("5.000");
      expect(text).toContain("sem símbolos invisíveis");
      expect(text).not.toContain("caracteres de controle");
      expect(text).not.toMatch(NAME_WORD);
    }
  });

  it("invalid_product_name fala do nome e do limite", () => {
    for (const action of ["create", "update"] as const) {
      const text = productErrorMessage(refusal("invalid_product_name"), action);
      expect(text).toContain("nome");
      expect(text).toContain("200");
      expect(text).toContain("sem símbolos invisíveis");
      expect(text).not.toContain("caracteres de controle");
      expect(text).not.toMatch(DESCRIPTION_WORD);
    }
  });

  it("sem reason cita o nome e a descrição", () => {
    for (const action of ["create", "update"] as const) {
      const text = productErrorMessage(refusal(), action);
      expect(text).toContain("nome");
      expect(text).toContain("descrição");
    }
  });
});
