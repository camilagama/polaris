import { describe, expect, it } from "vitest";
import { stringLiteralsAt } from "./visible-text";

/**
 * The reader the guards of the Admin's words stand on: a text it misses or changes is a text no guard judges.
 * A backslash meant for the file being read is written raw, or doubled in a plain string.
 */

const textsOf = (source: string) =>
  stringLiteralsAt(source).map(({ text }) => text);

describe("a quoted text", () => {
  it("is found on the line after a comment, and not inside it", () => {
    const source = ['// o "caso" do painel', 'const a = "Nenhum caso";'];
    expect(textsOf(source.join("\n"))).toEqual(["Nenhum caso"]);
  });

  it("reads an escaped line break or tab as a space, so two words never glue", () => {
    expect(textsOf(String.raw`const a = "um\ncaso\tnovo";`)).toEqual([
      "um caso novo",
    ]);
  });

  it("keeps an escaped quote or backslash in the text, without ending it there", () => {
    const source = String.raw`x("diz \"sim\" e \\ fim", 'd\'água')`;
    expect(textsOf(source)).toEqual([String.raw`diz "sim" e \ fim`, "d'água"]);
  });
});

describe("a template", () => {
  it("keeps a dollar sign that opens no expression", () => {
    expect(textsOf("const a = `R$ 10 por caso`;")).toEqual(["R$ 10 por caso"]);
  });

  it("keeps an escaped backtick in the text, without ending it there", () => {
    const source = 'const a = `o \\` caso`; "fim";';
    expect(textsOf(source)).toEqual(["o ` caso", "fim"]);
  });

  it("goes back to its text only at the brace that closes the expression, past nested objects", () => {
    const source = [
      "const a = `um $",
      '{f({ b: { c: 1 } }, "dentro")} caso`; "depois";',
    ].join("");
    expect(textsOf(source)).toEqual(["um ", "dentro", " caso", "depois"]);
  });
});
