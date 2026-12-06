import { describe, expect, it, vi } from "vitest";
import {
  blankComments,
  braceRanges,
  commentRanges,
  jsxBraceEnd,
  jsxChildBraces,
  jsxTagEnd,
  literalRanges,
  skipLiteral,
} from "./jsx-tag-end";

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

/** Leitor com o `skipQuoted` antigo: a barra escapa também num atributo entre aspas, então `title="C:\\"` não fecha e a tag engole o resto. */
function previousQuotedEnd(source: string, from: number): number {
  let cursor = from;
  while (cursor < source.length) {
    const ch = source[cursor] ?? "";
    if (ch === '"' || ch === "'") {
      cursor += 1;
      while (cursor < source.length && source[cursor] !== ch) {
        cursor += source[cursor] === "\\" ? 2 : 1;
      }
      cursor += 1;
    } else if (ch === ">") {
      return cursor;
    } else {
      cursor += 1;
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

  it("barra em atributo entre aspas é caractere comum: a aspa seguinte fecha o valor", () => {
    expect(tagOf('<Tag title="C:\\" href="x">y</Tag>')).toBe(
      '<Tag title="C:\\" href="x">'
    );
    expect(tagOf("<Tag title='C:\\' href='x'>y</Tag>")).toBe(
      "<Tag title='C:\\' href='x'>"
    );
  });

  it("controle plantado: o skipQuoted antigo (barra sempre escapa) reprova a barra em atributo", () => {
    const source = '<Tag title="C:\\" href="x">y</Tag>';
    expect(previousQuotedEnd(source, NAME)).toBe(source.length - 1);
  });

  it("aspas escapadas em string de {...} continuam escapando", () => {
    expect(tagOf('<Tag title={"a\\"b>"} id="z">x</Tag>')).toBe(
      '<Tag title={"a\\"b>"} id="z">'
    );
  });

  it("crase escapada em template dentro de @{...} continua escapando", () => {
    const source =
      "<Tag className={`a @{x ? `b\\`c>d` : ''} e`} id='k'>x</Tag>";
    expect(tagOf(source)).toBe(
      jsx("<Tag className={`a @{x ? `b\\`c>d` : ''} e`} id='k'>")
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

  it("barra no fim da linha termina a string, como a quebra: a linha seguinte volta a ser código", () => {
    const source = [
      "<Tag x={f( // don't use C:\\",
      ')} id="z">',
      "texto</Tag>",
    ].join("\n");
    expect(tagOf(source)).toBe(
      ["<Tag x={f( // don't use C:\\", ')} id="z">'].join("\n")
    );
  });

  it("valor de atributo entre aspas que atravessa a linha é um valor só, e o > dentro dele não fecha a tag", () => {
    expect(tagOf('<Tag title="a\nb > c\nd" id="z">x</Tag>')).toBe(
      '<Tag title="a\nb > c\nd" id="z">'
    );
    expect(tagOf("<Tag title='a\nb > c' id='z'>x</Tag>")).toBe(
      "<Tag title='a\nb > c' id='z'>"
    );
  });

  it("comentário entre atributos, com apóstrofo solto, não abre string que atravesse a linha", () => {
    const line = ["<Tag", "  // don't", '  id="z"', ">texto's</Tag>"].join(
      "\n"
    );
    expect(tagOf(line)).toBe(
      ["<Tag", "  // don't", '  id="z"', ">"].join("\n")
    );
    const block = '<Tag /* it\'s */ id="z" title="a > b">x\'s</Tag>';
    expect(tagOf(block)).toBe('<Tag /* it\'s */ id="z" title="a > b">');
  });

  it("> dentro de comentário entre atributos não fecha a tag", () => {
    expect(tagOf('<Tag // a > b\n id="z">x</Tag>')).toBe(
      '<Tag // a > b\n id="z">'
    );
    expect(tagOf('<Tag /* a > b */ id="z">x</Tag>')).toBe(
      '<Tag /* a > b */ id="z">'
    );
  });

  it("apóstrofo de texto JSX dentro de {...} é texto: o } depois dele, na mesma linha, fecha o bloco", () => {
    const source =
      "<Tag icon={a ? <><Triangle /> d'água</> : <Circle />} title=\"x > y\">texto's</Tag>";
    expect(tagOf(source)).toBe(
      '<Tag icon={a ? <><Triangle /> d\'água</> : <Circle />} title="x > y">'
    );
  });

  it.each([
    ["depois de &&", "{a && <b>d'água}</b>}"],
    ["depois de =>", "{() => <b>d'água}</b>}"],
    ["depois de return", "{() => { return <b>d'água}</b>; }}"],
    ["em elemento aninhado", "{a ? <p><b>x</b> d'água}</p> : null}"],
    ["com atributo e chave no texto", "{a ? <p id='k'>{n} d'água</p> : null}"],
  ])("texto JSX com apóstrofo e } %s", (_name, expression) => {
    const source = `<Tag x=${expression} id="z">texto's</Tag>`;
    expect(tagOf(source)).toBe(`<Tag x=${expression} id="z">`);
  });

  it("< de comparação e de tipo genérico não abre elemento: a string seguinte continua sendo string", () => {
    const comparison = `<Tag x={a < b ? "d'água" : 'e'} id="z">y</Tag>`;
    expect(tagOf(comparison)).toBe(`<Tag x={a < b ? "d'água" : 'e'} id="z">`);
    const generic = `<Tag x={useState<string>("d'água")} id="z">y</Tag>`;
    expect(tagOf(generic)).toBe(`<Tag x={useState<string>("d'água")} id="z">`);
  });

  it("< depois de um identificador não abre elemento, mesmo que o fechamento do mesmo nome venha depois da tag", () => {
    const source = `<Tag x={a<b>(x)} id="z">y</b></Tag>`;
    expect(tagOf(source)).toBe(`<Tag x={a<b>(x)} id="z">`);
  });

  it("fechamento de outro nome não fecha o elemento: o < volta a ser código", () => {
    const source = `<Tag x={f(<a><b>x, "}")} id="z">y</Tag>`;
    expect(tagOf(source)).toBe(`<Tag x={f(<a><b>x, "}")} id="z">`);
  });

  it("elemento que não fecha volta a ser lido como código", () => {
    const source = `<Tag x={f(<T,>(v) => v, "a}")} id="z">y</Tag>`;
    expect(tagOf(source)).toBe(`<Tag x={f(<T,>(v) => v, "a}")} id="z">`);
  });
});

describe("braceRanges", () => {
  const rangesOf = (text: string) =>
    braceRanges(text).map(([from, to]) => text.slice(from, to + 1));

  it("acha cada {...}, os aninhados também", () => {
    expect(rangesOf("<A a={x({ b: 1 })}>{c}</A>")).toEqual(
      expect.arrayContaining(["{x({ b: 1 })}", "{ b: 1 }", "{c}"])
    );
    expect(braceRanges("<A a={x({ b: 1 })}>{c}</A>")).toHaveLength(3);
  });

  it("chave dentro de string, de template e de valor de atributo não abre {...}", () => {
    expect(rangesOf(jsx('<A title="{" b={"}"} c={`@{1}}`}>x</A>'))).toEqual([
      '{"}"}',
      jsx("{`@{1}}`}"),
    ]);
  });

  it("apóstrofo de texto JSX dentro de {...} não esconde o } do bloco", () => {
    const text = "<A>{a ? <><Triangle /> d'água</> : <Circle />}</A>";
    expect(rangesOf(text)).toEqual([
      "{a ? <><Triangle /> d'água</> : <Circle />}",
    ]);
  });

  it("apóstrofo de texto JSX fora de {...} é texto", () => {
    expect(rangesOf("<A>d'água {a} e d'um {b}</A>")).toEqual(["{a}", "{b}"]);
  });

  it("chave dentro do texto de um elemento é um {...} de dentro do bloco", () => {
    const text = "<A>{a ? <p>d'{n}água</p> : null}</A>";
    expect(rangesOf(text)).toEqual(
      expect.arrayContaining(["{a ? <p>d'{n}água</p> : null}", "{n}"])
    );
    expect(braceRanges(text)).toHaveLength(2);
  });

  it("elemento que não fecha volta a ser código e não deixa faixa repetida", () => {
    const text = '<A>{f(<T,>(v) => {a}, "x")}</A>';
    expect(rangesOf(text).sort()).toEqual(["{a}", '{f(<T,>(v) => {a}, "x")}']);
  });

  it("bloco que não fecha não vira faixa", () => {
    expect(braceRanges("<A>{a ? <b>x</b>")).toEqual([]);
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

  it("a barra escapa a aspa: string de código JS, não valor de atributo", () => {
    expect(skipLiteral('"a\\"b"x', 0)).toBe(6);
  });

  it.each(["'", '"'])("aspa %s sem fechar na linha para na quebra", (quote) => {
    const source = `${quote}sem fechar\nlinha seguinte${quote}`;
    expect(skipLiteral(source, 0)).toBe(source.indexOf("\n"));
  });

  it("fora de aspas e crases anda um caractere", () => {
    expect(skipLiteral("a(b", 1)).toBe(2);
  });
});

const GENERIC_LINE =
  "  a: <T>(x: T, y: () => Promise<T>) => Promise<T>; // c\n";

/** Twice the tests of the reader's regexes measured in one `blankComments` of 40 `GENERIC_LINE`s, where each line reads the rest of the text once (quadratic); a reader that reads the nested attempts again takes about 8 times more per extra line and crosses this at 6 lines. */
const READER_STEPS_FOR_40_LINES = 15_000;

class StepLimitError extends Error {}

/** Steps the reader takes (each `RegExp.prototype.test` it runs) and the blanked source; past the limit it stops with the count above the limit, so an exponential reader fails fast instead of hanging. Any other error is thrown again. */
function countReaderSteps(source: string): [number, string] {
  const limit = READER_STEPS_FOR_40_LINES * 20;
  const { test } = RegExp.prototype;
  let count = 0;
  const spy = vi.spyOn(RegExp.prototype, "test").mockImplementation(function (
    this: RegExp,
    text: string
  ) {
    count += 1;
    if (count > limit) {
      throw new StepLimitError();
    }
    return test.call(this, text);
  });
  try {
    const blank = blankComments(source);
    return [count, blank];
  } catch (error) {
    if (error instanceof StepLimitError) {
      return [count, source];
    }
    throw error;
  } finally {
    spy.mockRestore();
  }
}

describe("blankComments", () => {
  it.each([
    ["x // c\ny", "x     \ny"],
    ["x /* c\nd */ y", "x     \n     y"],
    ["a = <p>{/* c */ b}</p>", "a = <p>{        b}</p>"],
    ["a = <p {...p} // c\n/>", "a = <p {...p}     \n/>"],
    ["a = `@{b // c\n}`", "a = `@{b     \n}`"],
  ])("apaga o comentário de código em %j", (sample, blank) => {
    expect(blankComments(jsx(sample))).toBe(jsx(blank));
  });

  it.each([
    "<a>https://x</a> y",
    "<p>a // b</p> y",
    "<p>a /* b */ c</p> y",
    "const u = \"http://x\"; const v = 'a // b';",
    "const r = /a\\//;",
    "a = <p>d'água // b</p>",
  ])("não apaga o que é texto em %j", (sample) => {
    expect(blankComments(sample)).toBe(sample);
  });

  it("um elemento que não fecha volta a ser lido como código", () => {
    expect(blankComments("a < b // c\nd")).toBe("a < b     \nd");
    expect(blankComments("x = <p>a // b\ny // c")).toBe(
      "x = <p>a     \ny     "
    );
  });

  it("tipos de função genérica em série não repetem a leitura (passos)", () => {
    const source = `type A = {\n${GENERIC_LINE.repeat(40)}};\n`;
    const [steps, blank] = countReaderSteps(source);
    expect(steps).toBeLessThanOrEqual(READER_STEPS_FOR_40_LINES);
    expect(blank.includes("// c")).toBe(false);
  });

  it("mantém o tamanho e as linhas", () => {
    const source = "// a\n<p>x // y</p> /* b\n */\n";
    const blank = blankComments(source);
    expect(blank).toHaveLength(source.length);
    expect(blank.split("\n")).toHaveLength(source.split("\n").length);
  });
});

describe("regex dentro de {...}", () => {
  it("a aspa de uma regex não abre string e o } depois dela fecha o bloco", () => {
    for (const text of [
      '{x.replace(/\'/g, "")} y',
      "{/'/.test(a)} y",
      "{a.split(/[\"']/)} y",
      "{a.match(/[}]/)} y",
      "{a ? /\\/'/ : null} y",
    ]) {
      expect(text.slice(0, jsxBraceEnd(text, 0))).toBe(text.slice(0, -2));
    }
  });

  it("depois de identificador, ) ou ] a barra é divisão", () => {
    for (const text of ["{a / b} y", "{f(a) / 2} y", "{a[0] / b[1]} y"]) {
      expect(text.slice(0, jsxBraceEnd(text, 0))).toBe(text.slice(0, -2));
    }
    expect(braceRanges("{a / 2 + '}'}")).toEqual([[0, 12]]);
  });

  it("regex que não fecha na linha volta a ser código", () => {
    expect(jsxBraceEnd("{a = /x\n}", 0)).toBe(9);
  });

  it("comentário com barra não é regex", () => {
    expect(jsxBraceEnd("{f(// it's\n a)} y", 0)).toBe(15);
  });
});

describe("jsxBraceEnd", () => {
  it("devolve o índice depois do } que fecha, e -1 quando não fecha", () => {
    expect(jsxBraceEnd("{a} b", 0)).toBe(3);
    expect(jsxBraceEnd("{a: {b}}", 0)).toBe(8);
    expect(jsxBraceEnd("{a: {b}", 0)).toBe(-1);
    expect(jsxBraceEnd("{", 0)).toBe(-1);
    expect(jsxBraceEnd("{a ? <b>it's</b> : 1}", 0)).toBe(21);
  });
});

describe("literalRanges", () => {
  const texts = (source: string) =>
    literalRanges(source).map(([start, end]) => source.slice(start, end));

  it("acha string, template e regex de código, com as aspas", () => {
    expect(texts(`a = "x" + 'y'; b = /z'/g; c = \`t\`;`)).toEqual([
      '"x"',
      "'y'",
      "/z'/g",
      "`t`",
    ]);
  });

  it("o placeholder do template é código: fica fora da faixa e as strings de dentro entram", () => {
    const source = jsx('`a @{f("b")} c`');
    expect(texts(source)).toEqual(["`a ", '"b"', " c`"]);
  });

  it("acha as strings dos atributos e das chaves de um elemento, e não o texto dele", () => {
    expect(texts(`<a title="t" x={'y'}>it's "q"</a>`)).toEqual(['"t"', "'y'"]);
  });

  it("elemento que não fecha volta a ser código e não deixa faixa do que leu", () => {
    expect(texts(`a = b < c ? "x" : <d title='y'`)).toEqual(['"x"', "'y'"]);
  });
});

describe("regex e divisão em código de topo", () => {
  it("a aspa de uma regex não esconde o comentário que vem depois", () => {
    const source = "a = /'/; // x\nb = 1;";
    expect(commentRanges(source)).toEqual([[9, 13]]);
    expect(blankComments(source)).toBe("a = /'/;     \nb = 1;");
  });

  it("a divisão não abre regex: a string depois dela é string e o comentário seguinte é lido", () => {
    for (const source of [
      'x = (a + b) / 2 + "\'"; // c',
      'x = a[0] / b[1] + "\'"; // c',
      'x = a / b + "\'"; // c',
    ]) {
      expect(commentRanges(source)).toHaveLength(1);
      expect(blankComments(source)).toBe(
        `${source.slice(0, source.indexOf("//"))}    `
      );
    }
  });

  it("as chaves filhas de um elemento seguem lidas depois de uma regex com aspa", () => {
    const source = "const r = /'/g;\nconst a = <p>{x}</p>;";
    expect(jsxChildBraces(source)).toEqual([
      [source.indexOf("{x}"), source.indexOf("{x}") + 2],
    ]);
  });
});
