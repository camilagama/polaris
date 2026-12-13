import { describe, expect, it } from "vitest";
import { DEFAULT_VARIANT_TEXT } from "./default-variant-text";

describe("DEFAULT_VARIANT_TEXT", () => {
  it("is the name of the default variant, byte by byte", () => {
    expect(DEFAULT_VARIANT_TEXT).toBe("Variante padrão");
  });
});
