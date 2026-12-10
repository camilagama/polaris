import { describe, expect, it } from "vitest";
import { isStorableText } from "./storable-text";

describe("isStorableText", () => {
  it("aceita texto comum", () => {
    expect(isStorableText("texto comum")).toBe(true);
  });

  it("aceita texto vazio", () => {
    expect(isStorableText("")).toBe(true);
  });

  it("recusa o caractere nulo", () => {
    expect(isStorableText("com\u0000nulo")).toBe(false);
  });

  it("recusa surrogate solto", () => {
    expect(isStorableText("\uD800")).toBe(false);
  });

  it("aceita par de surrogates válido", () => {
    expect(isStorableText("😀")).toBe(true);
  });
});
