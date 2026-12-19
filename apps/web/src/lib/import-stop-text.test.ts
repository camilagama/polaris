import { describe, expect, it } from "vitest";
import { stopAfterRowText } from "./import-stop-text";

describe("stopAfterRowText", () => {
  it("convida a parar depois desta linha enquanto não parou", () => {
    expect(stopAfterRowText(false)).toBe("Parar depois desta linha");
  });

  it("avisa que está parando, com reticências de um caractere", () => {
    expect(stopAfterRowText(true)).toBe("Parando depois desta linha…");
  });
});
