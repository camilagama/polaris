import { describe, expect, it } from "vitest";
import { personInitials } from "./person-initials";

describe("personInitials", () => {
  it("usa a primeira letra da primeira e da última palavra", () => {
    expect(personInitials("Ana Lima")).toBe("AL");
    expect(personInitials("Bruno de Freitas")).toBe("BF");
  });

  it("dá uma letra só para uma palavra", () => {
    expect(personInitials("maria")).toBe("M");
  });

  it("dá vazio para nome em branco", () => {
    expect(personInitials("")).toBe("");
    expect(personInitials("  ")).toBe("");
  });

  it("põe em maiúsculas pt-BR, com acento", () => {
    expect(personInitials("élio ávila")).toBe("ÉÁ");
  });

  it("toma o caractere inteiro, não metade de um par substituto", () => {
    expect(personInitials("😀 Ana")).toBe("😀A");
  });

  it("ignora espaços repetidos e nas pontas", () => {
    expect(personInitials("  Ana   Maria\tLima ")).toBe("AL");
  });
});
