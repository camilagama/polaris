import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { blankComments, commentRanges } from "./jsx-tag-end";

/**
 * DESIGN.md (quantidade): a number written for the person goes through `formatQuantity` (`lib/format.ts`,
 * `String(value).replace(thousandsPattern, ".")`), which does not depend on the ICU data of the browser. `toLocaleString`,
 * `toLocaleDateString` and `toLocaleTimeString` do, so the same count could read "2.000" in one browser and "2000" in
 * another. The rule reads the `.ts` and `.tsx` of `src/` (tests, the gallery, `server/`, `offline-poc/` and `ui/bklit/`
 * excluded), without comments and without the text of strings and templates, and fails a call to any of the three.
 * A comment is read only in code: `//` in the text of an element (`<a>https://x</a>`) is text, so a call after it on
 * the line is still read, and a `["toLocaleString"]` that sits in a comment is not a call.
 *
 * What it does not cover: `Intl.NumberFormat` (`payments-fee-model` uses it for a percentage with decimals) and
 * `Intl.DateTimeFormat` (the date formatters are another subject). A legitimate call written tomorrow either goes to
 * `lib/format.ts` or enters `EXCECOES` with its reason.
 *
 * `EXCECOES` is the closed list of the files that still call one, with how many calls and why. An entry whose file no
 * longer has exactly that many calls fails ("tire da lista"), so the list does not outlive the work.
 */
const web = fileURLToPath(new URL("..", import.meta.url));
const SRC = join(web, "src");

export const EXCECOES: readonly {
  file: string;
  usos: number;
  motivo: string;
}[] = [
  {
    file: "src/settings/settings-screen.tsx",
    motivo: "o arquivo está em outro PR em aberto: migra quando ele mesclar",
    usos: 1,
  },
];

const SOURCE = /\.tsx?$/;
const TEST_FILE = /\.test\.tsx?$/;
const DECLARATION = /\.d\.ts$/;
const EXCLUDED_DIRS = new Set([
  "__golden__",
  "bklit",
  "node_modules",
  "offline-poc",
  "server",
]);
const EXCLUDED_FILES = new Set(["src/ui/ui-gallery.tsx"]);
const LOCALE_NAME = /\.toLocale(?:Date|Time)?String\b/g;
const LOCALE_BRACKET = /\[\s*["'`]toLocale(?:Date|Time)?String["'`]\s*\]/g;

/**
 * The source with comments (the ones `commentRanges` finds in code) and the text of strings and templates turned into
 * spaces (newlines stay). The code inside a template's `${…}` is kept, since a call written there is a call. Quotes `'` and `"` end at the line, so an apostrophe
 * in JSX text does not swallow the rest of the file.
 */
export function codeOnly(source: string): string {
  let out = "";
  let index = 0;
  const templates: number[] = [];
  const blank = (text: string) => text.replace(/[^\n]/g, " ");
  const comments = new Map(commentRanges(source));
  while (index < source.length) {
    const char = source[index] ?? "";
    const next = source[index + 1] ?? "";
    const inTemplateText = templates.length > 0 && templates.at(-1) === 0;
    if (inTemplateText) {
      if (char === "\\") {
        out += blank(source.slice(index, index + 2));
        index += 2;
      } else if (char === "`") {
        templates.pop();
        out += char;
        index += 1;
      } else if (char === "$" && next === "{") {
        templates[templates.length - 1] = 1;
        out += "${";
        index += 2;
      } else {
        out += blank(char);
        index += 1;
      }
    } else if (comments.has(index)) {
      const stop = comments.get(index) ?? source.length;
      out += blank(source.slice(index, stop));
      index = stop;
    } else if (char === '"' || char === "'") {
      let stop = index + 1;
      while (stop < source.length && source[stop] !== char) {
        if (source[stop] === "\n") {
          break;
        }
        stop += source[stop] === "\\" ? 2 : 1;
      }
      const end = source[stop] === char ? stop + 1 : stop;
      out +=
        char + blank(source.slice(index + 1, stop)) + (end > stop ? char : "");
      index = end;
    } else if (char === "`") {
      templates.push(0);
      out += char;
      index += 1;
    } else if (templates.length > 0 && char === "{") {
      templates.push(2);
      out += char;
      index += 1;
    } else if (templates.length > 0 && char === "}") {
      if (templates.at(-1) === 2) {
        templates.pop();
      } else {
        templates[templates.length - 1] = 0;
      }
      out += char;
      index += 1;
    } else {
      out += char;
      index += 1;
    }
  }
  return out;
}

export function localeCalls(source: string): number {
  return (
    [...codeOnly(source).matchAll(LOCALE_NAME)].length +
    [...blankComments(source).matchAll(LOCALE_BRACKET)].length
  );
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir)
    .sort()
    .flatMap((name) => {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) {
        return EXCLUDED_DIRS.has(name) ? [] : sourceFiles(path);
      }
      const file = relative(web, path).replaceAll("\\", "/");
      return SOURCE.test(name) &&
        !TEST_FILE.test(name) &&
        !DECLARATION.test(name) &&
        !EXCLUDED_FILES.has(file)
        ? [path]
        : [];
    });
}

const sources = sourceFiles(SRC)
  .map((path) => ({
    file: relative(web, path).replaceAll("\\", "/"),
    text: readFileSync(path, "utf8"),
  }))
  .sort((a, b) => a.file.localeCompare(b.file));

interface Entry {
  file: string;
  text: string;
}

export function listProblems(
  excecoes: readonly { file: string; usos: number; motivo: string }[],
  entries: readonly Entry[]
): string[] {
  const calls = new Map(
    entries.map((item) => [item.file, localeCalls(item.text)] as const)
  );
  const listed = new Map(excecoes.map((item) => [item.file, item] as const));
  const files = excecoes.map((item) => item.file);
  return [
    ...[...calls]
      .filter(([file, count]) => count > 0 && !listed.has(file))
      .map(
        ([file, count]) =>
          `${file}: ${count} chamada(s) de toLocale*String; passe a quantidade por formatQuantity (lib/format.ts) ou, com motivo, entre em EXCECOES`
      ),
    ...excecoes
      .filter((item) => (calls.get(item.file) ?? 0) !== item.usos)
      .map(
        (item) =>
          `${item.file}: EXCECOES diz ${item.usos} uso(s) e o arquivo tem ${calls.get(item.file) ?? 0} (ou não existe): tire da lista ou corrija a conta`
      ),
    ...excecoes
      .filter((item) => item.motivo.trim() === "")
      .map((item) => `${item.file}: entrada de EXCECOES sem motivo`),
    ...(files.every(
      (file, index) => index === 0 || (files[index - 1] ?? "") < file
    )
      ? []
      : ["EXCECOES fora de ordem ou com repetição"]),
  ];
}

describe("número para a pessoa sem toLocaleString", () => {
  it("os arquivos de src/ não chamam toLocale*String fora da lista exata", () => {
    expect(listProblems(EXCECOES, sources)).toEqual([]);
  });

  it("lê arquivos de src/", () => {
    expect(sources.length).toBeGreaterThan(100);
    expect(sources.map((item) => item.file)).toContain("src/lib/format.ts");
    expect(sources.map((item) => item.file)).not.toContain(
      "src/offline-poc/runtime.ts"
    );
  });

  it("a varredura mantém o tamanho e as linhas de cada arquivo", () => {
    const moved = sources.filter((item) => {
      const code = codeOnly(item.text);
      return (
        code.length !== item.text.length ||
        code.split("\n").length !== item.text.split("\n").length
      );
    });
    expect(moved.map((item) => item.file)).toEqual([]);
  });
});

const DOLLAR_BRACE = ["$", "{"].join("");
const fx = (text: string) =>
  text.replaceAll("«", DOLLAR_BRACE).replaceAll("»", "}");
const fonte = (text: string, file = "src/a.tsx") => ({ file, text });

describe("controle plantado da regra", () => {
  it("T1: reprova toLocaleString num .tsx fora da lista e nomeia o arquivo", () => {
    const problems = listProblems(
      [],
      [fonte('const t = (5).toLocaleString("pt-BR");', "src/x/tela.tsx")]
    );
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("src/x/tela.tsx");
  });

  it("T2: reprova toLocaleDateString e toLocaleTimeString", () => {
    expect(localeCalls("d.toLocaleDateString()")).toBe(1);
    expect(localeCalls("d.toLocaleTimeString('pt-BR')")).toBe(1);
    expect(localeCalls("d.toLocaleString ()")).toBe(1);
    expect(localeCalls('d["toLocaleString"](1)')).toBe(1);
    expect(localeCalls("Number.prototype.toLocaleString.call(n)")).toBe(1);
    expect(localeCalls("const f = n.toLocaleDateString.bind(n);")).toBe(1);
    expect(localeCalls("n.toLocaleUpperCase()")).toBe(0);
    expect(
      listProblems(
        [],
        [fonte("d.toLocaleDateString(); d.toLocaleTimeString();")]
      )
    ).toHaveLength(1);
  });

  it("T3: reprova a exceção tirada com o uso ainda lá", () => {
    expect(
      listProblems([], [fonte("x.toLocaleString()", "src/a.tsx")])
    ).toHaveLength(1);
  });

  it("T4: reprova a exceção que ficou depois de migrar a linha", () => {
    const problems = listProblems(
      [{ file: "src/a.tsx", motivo: "outro PR", usos: 1 }],
      [fonte("formatQuantity(x)")]
    );
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("tire da lista");
  });

  it("T5: não lê a chamada que só está num comentário ou num texto", () => {
    expect(localeCalls("// x.toLocaleString()")).toBe(0);
    expect(localeCalls("/* x.toLocaleString() */")).toBe(0);
    expect(localeCalls('const t = "use .toLocaleString() não";')).toBe(0);
    expect(localeCalls("const t = 'x.toLocaleDateString()';")).toBe(0);
    expect(localeCalls("const t = `x.toLocaleTimeString()`;")).toBe(0);
    expect(localeCalls("<p>Não use toLocaleString() aqui</p>")).toBe(0);
  });

  it("lê a chamada escrita dentro da interpolação de um template", () => {
    expect(localeCalls(fx("`«n.toLocaleString()» formas`"))).toBe(1);
    expect(localeCalls(fx("`a «`b «n.toLocaleString()»`» c`"))).toBe(1);
    expect(localeCalls(fx("`«fn({ a: 1 }).toLocaleString()»`"))).toBe(1);
  });

  it("o // do texto de JSX não é comentário: a chamada depois dele, na linha, conta", () => {
    expect(localeCalls("<a>https://x</a> n.toLocaleString();")).toBe(1);
    expect(localeCalls("<p>a // b</p> n.toLocaleDateString();")).toBe(1);
    expect(localeCalls('<p>a // b</p> d["toLocaleString"]();')).toBe(1);
    expect(localeCalls("<p>a /* b */</p> n.toLocaleTimeString();")).toBe(1);
    expect(localeCalls("<p>{/* c */ n.toLocaleString()}</p>")).toBe(1);
  });

  it("o comentário de código com a forma de colchetes não é chamada", () => {
    expect(localeCalls('// d["toLocaleString"]()')).toBe(0);
    expect(localeCalls('/* d["toLocaleDateString"]() */')).toBe(0);
    expect(localeCalls("x(); // d['toLocaleTimeString']()")).toBe(0);
    expect(localeCalls('<p>{/* d["toLocaleString"]() */}</p>')).toBe(0);
    expect(localeCalls('x // c\nd["toLocaleString"]()')).toBe(1);
  });

  it("um apóstrofo em texto de JSX não engole o resto do arquivo", () => {
    expect(localeCalls("<p>d'água</p>\nx.toLocaleString();")).toBe(1);
  });

  it("a exceção cobre só a conta dela", () => {
    const excecao = [{ file: "src/a.tsx", motivo: "outro PR", usos: 1 }];
    expect(listProblems(excecao, [fonte("x.toLocaleString()")])).toEqual([]);
    expect(
      listProblems(excecao, [fonte("x.toLocaleString(); y.toLocaleString()")])
    ).toHaveLength(1);
  });

  it("reprova a entrada sem motivo, fora de ordem ou repetida", () => {
    const text = "x.toLocaleString()";
    expect(
      listProblems([{ file: "src/a.tsx", motivo: " ", usos: 1 }], [fonte(text)])
    ).toHaveLength(1);
    expect(
      listProblems(
        [
          { file: "src/b.tsx", motivo: "x", usos: 1 },
          { file: "src/a.tsx", motivo: "x", usos: 1 },
        ],
        [fonte(text, "src/a.tsx"), fonte(text, "src/b.tsx")]
      )
    ).toEqual(["EXCECOES fora de ordem ou com repetição"]);
  });
});
