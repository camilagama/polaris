import { describe, expect, it } from "vitest";
import { displayItemLabel } from "./sale-form-model";

describe("displayItemLabel: o item se escreve com o mesmo separador em toda tela", () => {
  it("lê o texto guardado com travessão longo com ponto médio", () => {
    expect(displayItemLabel("Calça jeans — 42")).toBe("Calça jeans · 42");
    expect(displayItemLabel("Camiseta — Azul / M")).toBe("Camiseta · Azul / M");
  });

  it("deixa como está o que já vem com ponto médio ou sem variante", () => {
    expect(displayItemLabel("Camiseta · Azul")).toBe("Camiseta · Azul");
    expect(displayItemLabel("Vela aromática")).toBe("Vela aromática");
  });

  it("troca só o primeiro separador, o do nome com a variante", () => {
    expect(displayItemLabel("Kit — verão — M")).toBe("Kit · verão — M");
  });
});
