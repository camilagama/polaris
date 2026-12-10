import { describe, expect, it } from "vitest";
import { isUuid } from "./uuid";

const VALID = "123e4567-e89b-42d3-a456-426614174000";

describe("isUuid", () => {
  it("aceita um UUID em minúsculas para o caminho do Admin seguir", () => {
    expect(isUuid(VALID)).toBe(true);
  });

  it("aceita o mesmo UUID em maiúsculas", () => {
    expect(isUuid(VALID.toUpperCase())).toBe(true);
  });

  it("aceita as versões de 1 a 8", () => {
    for (const version of ["1", "2", "3", "4", "5", "6", "7", "8"]) {
      expect(isUuid(`123e4567-e89b-${version}2d3-a456-426614174000`)).toBe(
        true
      );
    }
  });

  it("recusa a versão 0 e a 9", () => {
    expect(isUuid("123e4567-e89b-02d3-a456-426614174000")).toBe(false);
    expect(isUuid("123e4567-e89b-92d3-a456-426614174000")).toBe(false);
  });

  it("aceita as variantes 8, 9, a e b e recusa as demais", () => {
    for (const variant of ["8", "9", "a", "b", "A", "B"]) {
      expect(isUuid(`123e4567-e89b-42d3-${variant}456-426614174000`)).toBe(
        true
      );
    }
    for (const variant of ["0", "7", "c", "f"]) {
      expect(isUuid(`123e4567-e89b-42d3-${variant}456-426614174000`)).toBe(
        false
      );
    }
  });

  it("recusa UUID sem hífens", () => {
    expect(isUuid(VALID.replaceAll("-", ""))).toBe(false);
  });

  it("recusa espaço em volta, para texto de fora não entrar no caminho", () => {
    expect(isUuid(` ${VALID}`)).toBe(false);
    expect(isUuid(`${VALID} `)).toBe(false);
    expect(isUuid(`${VALID}\n`)).toBe(false);
  });

  it("recusa caminho com ../ mesmo contendo um UUID válido", () => {
    expect(isUuid(`../${VALID}`)).toBe(false);
    expect(isUuid(`${VALID}/../x`)).toBe(false);
    expect(isUuid("../")).toBe(false);
  });

  it("recusa caractere fora de hexadecimal e grupo de tamanho errado", () => {
    expect(isUuid("123e4567-e89b-42d3-a456-42661417400g")).toBe(false);
    expect(isUuid("123e4567-e89b-42d3-a456-4266141740000")).toBe(false);
    expect(isUuid("123e4567-e89b-42d3-a456-42661417400")).toBe(false);
  });

  it("recusa texto vazio", () => {
    expect(isUuid("")).toBe(false);
  });

  it("recusa o que não é texto", () => {
    expect(isUuid(null)).toBe(false);
    expect(isUuid(undefined)).toBe(false);
    expect(isUuid(123)).toBe(false);
    expect(isUuid({})).toBe(false);
    expect(isUuid({ toString: () => VALID })).toBe(false);
  });
});
