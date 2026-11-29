import { describe, expect, it } from "vitest";
import { jsxTagEnd, skipLiteral } from "./jsx-tag-end";

const NAME = "<Tag".length;

/** Writes `@{` where the sample needs a template placeholder, so the file has no `$` + `{` in a plain string (Biome noTemplateCurlyInString). */
const jsx = (text: string): string => text.replaceAll("@{", "$\u007B");

function tagOf(sample: string): string {
  const source = jsx(sample);
  return source.slice(0, jsxTagEnd(source, NAME) + 1);
}

/** Leitor ingênuo que trata a crase como aspas simples: a crase dentro de uma string de `@{...}` inverte a paridade e ele engole a tag até o fim. */
function previousTagEnd(source: string, from: number): number {
  let depth = 0;
  let quote: string | null = null;
  for (let at = from; at < source.length; at += 1) {
    const ch = source[at] ?? "";
    if (quote !== null) {
      if (ch === "\\") {
        at += 1;
      } else if (ch === quote) {
        quote = null;
      }
    } else if (ch === '"' || ch === "'" || ch === "`") {
      quote = ch;
    } else if (ch === "{") {
      depth += 1;
    } else if (ch === "}") {
      depth -= 1;
    } else if (ch === ">" && depth <= 0) {
      return at;
    }
  }
  return source.length - 1;
}

const NESTED_BACKTICK =
  '<Tag className={`a @{open ? "`" : ""} has-[>svg]:pl-0 font-medium text-sm`} id="z">texto</Tag>';
const NESTED_BACKTICK_TAG =
  '<Tag className={`a @{open ? "`" : ""} has-[>svg]:pl-0 font-medium text-sm`} id="z">';

describe("jsxTagEnd", () => {
  it("crase dentro de @{...} não fecha a leitura do template cedo", () => {
    expect(tagOf(NESTED_BACKTICK)).toBe(jsx(NESTED_BACKTICK_TAG));
  });

  it("controle plantado: o leitor anterior reprova o caso da crase dentro de @{...}", () => {
    const source = jsx(NESTED_BACKTICK);
    const end = previousTagEnd(source, NAME);
    expect(end).toBe(source.length - 1);
  });

  it("template literal dentro de @{...} em vários níveis", () => {
    const source =
      "<Tag className={`a @{x ? `b @{y ? `c>d` : 'e'}` : ''} f`} id='k'>x</Tag>";
    expect(tagOf(source)).toBe(
      jsx("<Tag className={`a @{x ? `b @{y ? `c>d` : 'e'}` : ''} f`} id='k'>")
    );
  });

  it("chaves dentro de @{...} e fora de string não desequilibram a leitura", () => {
    const source =
      "<Tag style={{ width: `@{a({ b: 1 }).w}px` }} className={x}>x</Tag>";
    expect(tagOf(source)).toBe(
      jsx("<Tag style={{ width: `@{a({ b: 1 }).w}px` }} className={x}>")
    );
  });

  it("crase fora de chaves abre string", () => {
    expect(tagOf('<Tag className=`a>b` id="x">y</Tag>')).toBe(
      '<Tag className=`a>b` id="x">'
    );
  });

  it("> dentro de aspas duplas e simples não fecha a tag", () => {
    expect(tagOf('<Tag className="has-[>svg]:pl-0 a">x</Tag>')).toBe(
      '<Tag className="has-[>svg]:pl-0 a">'
    );
    expect(tagOf("<Tag className='has-[>svg]:pl-0 a'>x</Tag>")).toBe(
      "<Tag className='has-[>svg]:pl-0 a'>"
    );
  });

  it("> dentro de expressão (=>, comparação) não fecha a tag", () => {
    expect(tagOf('<Tag onClick={() => go(a > b)} className="x">y</Tag>')).toBe(
      '<Tag onClick={() => go(a > b)} className="x">'
    );
  });

  it("aspas escapadas não encerram a string", () => {
    expect(tagOf('<Tag title={"a\\"}>b"} id="z">x</Tag>')).toBe(
      '<Tag title={"a\\"}>b"} id="z">'
    );
  });

  it("tag que fecha com /> termina no >", () => {
    expect(tagOf('<Tag className="x" onClick={() => go()} />resto')).toBe(
      '<Tag className="x" onClick={() => go()} />'
    );
  });

  it("tag que não fecha devolve o último índice", () => {
    const source = jsx("<Tag className={`a @{b");
    expect(jsxTagEnd(source, NAME)).toBe(source.length - 1);
  });

  it("apóstrofo solto num comentário dentro de cn(...) para na quebra de linha", () => {
    const source = [
      "<Tag className={cn(",
      "  // don't wrap",
      '  "a has-[>svg]:pl-0",',
      '  open && "b"',
      ')} id="z">',
      "texto's</Tag>",
    ].join("\n");
    const opening = 'id="z">';
    expect(source.slice(0, jsxTagEnd(source, NAME) + 1)).toBe(
      source.slice(0, source.indexOf(opening) + opening.length)
    );
  });
});

describe("skipLiteral", () => {
  it.each([
    ['"a)"x', 4],
    ["'a`b'x", 5],
    ["`a`x", 3],
    ['`a @{x ? `)` : "`"} b`x', 22],
  ])("%s termina logo depois da string ou do template", (sample, end) => {
    expect(skipLiteral(jsx(sample), 0)).toBe(end);
  });

  it.each(["'", '"'])("aspa %s sem fechar na linha para na quebra", (quote) => {
    const source = `${quote}sem fechar\nlinha seguinte${quote}`;
    expect(skipLiteral(source, 0)).toBe(source.indexOf("\n"));
  });

  it("fora de aspas e crases anda um caractere", () => {
    expect(skipLiteral("a(b", 1)).toBe(2);
  });
});
