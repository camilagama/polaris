import { describe, expect, it } from "vitest";
import { categoryNameCodePointLength, categoryNameSchema } from "./index";

describe("categoryNameCodePointLength", () => {
  it("ignora os espaços das pontas", () => {
    expect(categoryNameCodePointLength("  ab  ")).toBe(2);
  });

  it("conta uma letra acentuada como 1", () => {
    expect(categoryNameCodePointLength("é")).toBe(1);
  });

  it("conta um emoji de um code point como 1", () => {
    expect(categoryNameCodePointLength("😀")).toBe(1);
  });

  it("conta code points, não grafemas: a família de 3 pessoas com ZWJ vale 5, como no domínio e no CHECK do banco", () => {
    expect(categoryNameCodePointLength("👨‍👩‍👧")).toBe(5);
  });

  it("devolve 0 para texto vazio ou só de espaços", () => {
    expect(categoryNameCodePointLength("")).toBe(0);
    expect(categoryNameCodePointLength("   ")).toBe(0);
  });
});

describe("categoryNameSchema", () => {
  it("aceita o nome no limite de 100 do domínio", () => {
    expect(categoryNameSchema.safeParse("a".repeat(100)).success).toBe(true);
  });

  it("recusa o nome um code point acima do limite de 100 do domínio", () => {
    expect(categoryNameSchema.safeParse("a".repeat(101)).success).toBe(false);
  });
});
