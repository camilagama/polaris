import { describe, expect, it } from "vitest";
import { capitalizeFirst } from "./capitalize-first";

describe("capitalizeFirst", () => {
  it("põe a primeira letra em maiúscula e mantém o resto", () => {
    expect(capitalizeFirst("outubro de 2026")).toBe("Outubro de 2026");
  });

  it("devolve o texto vazio como está", () => {
    expect(capitalizeFirst("")).toBe("");
  });

  it("não mexe no resto do texto", () => {
    expect(capitalizeFirst("mARÇO")).toBe("MARÇO");
  });

  it("aceita letra acentuada na frente", () => {
    expect(capitalizeFirst("évora")).toBe("Évora");
  });
});
