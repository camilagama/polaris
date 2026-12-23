import { describe, expect, it } from "vitest";
import { storeInitials } from "./store-initials";

describe("storeInitials: separadores e letras com acento", () => {
  it.each(["clara_souza@exemplo.com.br", "clara-souza@exemplo.com.br"])(
    "%s tem as iniciais das duas partes",
    (email) => {
      expect(storeInitials(email)).toBe("CS");
    }
  );

  it("a letra acentuada no começo da palavra é a inicial", () => {
    expect(storeInitials("Ótica Ângela")).toBe("ÓÂ");
  });

  it("o i minúsculo vira I sem ponto, como em português", () => {
    expect(storeInitials("ipê móveis")).toBe("IM");
  });
});
