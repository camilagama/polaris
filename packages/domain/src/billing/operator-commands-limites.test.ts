import { describe, expect, it } from "vitest";
import {
  normalizeOperatorReason,
  OPERATOR_REASON_MAX_LENGTH,
} from "./operator-commands";

describe("normalizeOperatorReason: limites do tamanho", () => {
  it("o teto é 300", () => {
    expect(OPERATOR_REASON_MAX_LENGTH).toBe(300);
  });

  it("1 caractere é aceito e devolvido igual", () => {
    expect(normalizeOperatorReason("a")).toBe("a");
    expect(normalizeOperatorReason("😀")).toBe("😀");
  });

  it("1 caractere entre espaços é aceito e devolvido sem os espaços", () => {
    expect(normalizeOperatorReason("  a  ")).toBe("a");
  });

  it.each([
    ["vazio", ""],
    ["1 espaço", " "],
    ["só espaços", "     "],
    ["espaço, tabulação e quebras de linha", " \t\r\n "],
  ])("0 caractere depois do trim (%s) devolve null", (_label, text) => {
    expect(normalizeOperatorReason(text)).toBeNull();
  });

  it("300 caracteres é aceito e 301 é recusado", () => {
    expect(normalizeOperatorReason("a".repeat(300))).toBe("a".repeat(300));
    expect(normalizeOperatorReason("a".repeat(301))).toBeNull();
  });

  it("conta caracteres, não bytes nem unidades UTF-16: 300 com acento e 300 emojis cabem, 301 não", () => {
    expect(normalizeOperatorReason("é".repeat(300))).toBe("é".repeat(300));
    expect(normalizeOperatorReason("é".repeat(301))).toBeNull();
    expect(normalizeOperatorReason("😀".repeat(300))).toBe("😀".repeat(300));
    expect(normalizeOperatorReason("😀".repeat(301))).toBeNull();
  });

  it("o espaço das pontas não conta no teto: 300 com espaços dos dois lados é aceito, 301 é recusado", () => {
    expect(normalizeOperatorReason(` ${"a".repeat(300)} `)).toBe(
      "a".repeat(300)
    );
    expect(normalizeOperatorReason(` ${"a".repeat(301)} `)).toBeNull();
  });

  it("o espaço do meio conta no teto: 299 letras e 1 espaço no meio cabem, 300 letras e 1 espaço não", () => {
    const fits = `${"a".repeat(150)} ${"a".repeat(149)}`;
    const over = `${"a".repeat(150)} ${"a".repeat(150)}`;
    expect([...fits]).toHaveLength(300);
    expect(normalizeOperatorReason(fits)).toBe(fits);
    expect([...over]).toHaveLength(301);
    expect(normalizeOperatorReason(over)).toBeNull();
  });
});

describe("normalizeOperatorReason: limites dos caracteres de controle", () => {
  const controlAt = (code: number) => `a${String.fromCodePoint(code)}b`;

  it("U+001F (31), o último controle, é recusado no meio", () => {
    expect(normalizeOperatorReason(controlAt(31))).toBeNull();
  });

  it("U+0020 (32), o espaço, é aceito no meio e devolvido igual", () => {
    expect(normalizeOperatorReason(controlAt(32))).toBe("a b");
  });

  it("U+0000 (0), o primeiro controle, é recusado no meio", () => {
    expect(normalizeOperatorReason(controlAt(0))).toBeNull();
  });

  it("U+007E (126) é aceito, U+007F (127) é recusado e U+0080 (128) é aceito", () => {
    expect(normalizeOperatorReason(controlAt(126))).toBe("a~b");
    expect(normalizeOperatorReason(controlAt(127))).toBeNull();
    expect(normalizeOperatorReason(controlAt(128))).toBe("a\u0080b");
  });

  it("U+001F e U+007F sozinhos, que o trim não tira, são recusados", () => {
    expect(normalizeOperatorReason(String.fromCodePoint(31))).toBeNull();
    expect(normalizeOperatorReason(String.fromCodePoint(127))).toBeNull();
  });

  it("controle na ponta, depois dos espaços que o trim tira, é recusado", () => {
    expect(
      normalizeOperatorReason(` ${String.fromCodePoint(31)}abc `)
    ).toBeNull();
    expect(
      normalizeOperatorReason(` abc${String.fromCodePoint(127)} `)
    ).toBeNull();
  });

  it("controle no último caractere de um texto de 300 é recusado; o espaço no mesmo lugar é aceito", () => {
    const withControl = `${"a".repeat(298)}${String.fromCodePoint(31)}b`;
    const withSpace = `${"a".repeat(298)} b`;
    expect([...withControl]).toHaveLength(300);
    expect(normalizeOperatorReason(withControl)).toBeNull();
    expect(normalizeOperatorReason(withSpace)).toBe(withSpace);
  });
});
