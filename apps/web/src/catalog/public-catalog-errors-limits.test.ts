import { describe, expect, it, vi } from "vitest";

vi.mock("@polaris/domain/catalog/public-catalog", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("@polaris/domain/catalog/public-catalog")
  >()),
  MAX_PUBLIC_DESCRIPTION_LENGTH: 279,
  MAX_PUBLIC_NAME_LENGTH: 79,
  MIN_SLUG_LENGTH: 4,
  MAX_SLUG_LENGTH: 39,
}));

const { profileRefusalText } = await import("./public-catalog-errors");

describe("profileRefusalText: os limites vêm do domínio", () => {
  it("a frase da descrição segue o limite do domínio", () => {
    expect(profileRefusalText("invalid_description")).toBe(
      "A descrição pode ter no máximo 279 caracteres e não aceita caracteres ocultos."
    );
  });

  it("a frase do nome segue o limite do domínio", () => {
    expect(profileRefusalText("invalid_name")).toBe(
      "Informe o nome público (até 79 caracteres, sem caracteres ocultos)."
    );
  });

  it("a frase do endereço segue os dois limites do domínio", () => {
    expect(profileRefusalText("invalid_slug")).toBe(
      "O endereço precisa ter de 4 a 39 caracteres: letras minúsculas, números e hífens, sem hífen no começo nem no fim."
    );
  });
});
