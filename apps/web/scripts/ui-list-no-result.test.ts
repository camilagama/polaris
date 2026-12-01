import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * The sentence a list says when the search found nothing is the `ListNoResult` of `src/ui/list-notice.tsx`, which
 * calls the `StatusLine` of `src/ui/status-line.tsx`, where the status role and the muted tone are written once. A
 * `<p role="status">` written by hand inside an `emptyNotice={…}` is the copy it replaced. The rule reads the `.tsx` of `src/` (tests excluded) and a control case is planted for
 * each way to break it.
 *
 * It sees only the paragraph written inside the literal braces of `emptyNotice={…}`: one built in a helper the prop
 * calls, or written outside the prop, is not read.
 *
 * `EXCEPTIONS` is the closed list of the files that may keep the paragraph by hand, each with why; it is empty. An
 * entry whose file no longer writes the paragraph, or is gone, fails too, so the list only shrinks.
 */
const web = fileURLToPath(new URL("..", import.meta.url));
const SRC = join(web, "src");

export const EXCEPTIONS: readonly { file: string; reason: string }[] = [];

const TSX = /\.tsx$/;
const TEST_FILE = /\.test\.tsx$/;
const PROP = /\bemptyNotice\s*=\s*\{/g;
const PARAGRAPH = /<p(?=[\s>/])/g;
const STATUS_ROLE =
  /\brole\s*=\s*(?:"status"|'status'|\{\s*["'`]status["'`]\s*\})/;

/** Comments become spaces (newlines stay), so a commented block is not read and the lines keep their numbers. */
const blankComments = (text: string) =>
  text.replace(/\/\*[\s\S]*?\*\/|(?:^|\s)\/\/[^\n]*/gm, (part) =>
    part.replace(/[^\n]/g, " ")
  );

/** The index of the `}` that closes the brace at `open`, skipping strings and nested braces; -1 when it never closes. */
function closingBrace(text: string, open: number): number {
  let depth = 0;
  let quote = "";
  for (let i = open; i < text.length; i += 1) {
    const char = text[i];
    if (quote) {
      if (char === "\\") {
        i += 1;
      } else if (char === quote) {
        quote = "";
      }
    } else if (char === '"' || char === "'" || char === "`") {
      quote = char;
    } else if (char === "{") {
      depth += 1;
    } else if (char === "}") {
      depth -= 1;
      if (depth === 0) {
        return i;
      }
    }
  }
  return -1;
}

/** The index of the `>` that ends the opening tag starting at `from`, outside braces and strings; -1 when there is none. */
function tagEnd(text: string, from: number): number {
  let depth = 0;
  let quote = "";
  for (let i = from; i < text.length; i += 1) {
    const char = text[i];
    if (quote) {
      if (char === "\\") {
        i += 1;
      } else if (char === quote) {
        quote = "";
      }
    } else if (char === '"' || char === "'" || char === "`") {
      quote = char;
    } else if (char === "{") {
      depth += 1;
    } else if (char === "}") {
      depth -= 1;
    } else if (char === ">" && depth === 0) {
      return i;
    }
  }
  return -1;
}

/** The lines of the `<p role="status">` written inside an `emptyNotice={…}`: the sentence of a search with no result, by hand. */
export function handwrittenNoResults(source: string): number[] {
  const text = blankComments(source);
  const lines: number[] = [];
  for (const prop of text.matchAll(PROP)) {
    const open = prop.index + prop[0].length - 1;
    const close = closingBrace(text, open);
    const body = text.slice(open, close === -1 ? text.length : close);
    for (const paragraph of body.matchAll(PARAGRAPH)) {
      const from = open + paragraph.index;
      const end = tagEnd(text, from + 2);
      const tag = text.slice(from, end === -1 ? text.length : end);
      if (STATUS_ROLE.test(tag)) {
        lines.push(text.slice(0, from).split("\n").length);
      }
    }
  }
  return lines.sort((a, b) => a - b);
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      return sourceFiles(path);
    }
    return TSX.test(name) && !TEST_FILE.test(name) ? [path] : [];
  });
}

const sources = sourceFiles(SRC)
  .map((path) => ({
    file: relative(web, path).replaceAll("\\", "/"),
    text: readFileSync(path, "utf8"),
  }))
  .sort((a, b) => a.file.localeCompare(b.file));

/** What is wrong between the closed list and the files: a paragraph by hand off the list, an entry with none, a missing file, order, repeats and an empty reason. */
export function noResultProblems(
  exceptions: readonly { file: string; reason: string }[],
  entries: readonly { file: string; text: string }[]
): string[] {
  const listed = new Set(exceptions.map((entry) => entry.file));
  const faulty = entries.filter(
    (entry) => handwrittenNoResults(entry.text).length > 0
  );
  const withParagraph = new Set(faulty.map((entry) => entry.file));
  const known = new Set(entries.map((entry) => entry.file));
  const files = exceptions.map((entry) => entry.file);
  return [
    ...faulty
      .filter((entry) => !listed.has(entry.file))
      .map(
        (entry) =>
          `${entry.file}: <p role="status"> escrito à mão num emptyNotice (linha ${handwrittenNoResults(entry.text).join(", ")}); use <ListNoResult> de @/ui/list-notice`
      ),
    ...files
      .filter((file) => !(known.has(file) && withParagraph.has(file)))
      .map(
        (file) =>
          `${file}: entrada de EXCEPTIONS sem arquivo ou sem o parágrafo escrito à mão; tire-a da lista`
      ),
    ...exceptions
      .filter((entry) => entry.reason.trim() === "")
      .map((entry) => `${entry.file}: entrada de EXCEPTIONS sem o motivo`),
    ...(files.every(
      (file, index) => index === 0 || (files[index - 1] ?? "") < file
    )
      ? []
      : ["EXCEPTIONS fora de ordem ou com repetição"]),
  ];
}

describe("a frase de busca sem resultado (ListNoResult)", () => {
  it("nenhum emptyNotice de src/ escreve o parágrafo à mão, e EXCEPTIONS é exata", () => {
    expect(noResultProblems(EXCEPTIONS, sources)).toEqual([]);
  });

  it("a peça existe e chama a StatusLine, que escreve o papel de status", () => {
    const piece = sources.find(
      (entry) => entry.file === "src/ui/list-notice.tsx"
    );
    expect(piece?.text).toContain("export function ListNoResult");
    expect(piece?.text).toContain("<StatusLine>");
  });

  it("o teste vê emptyNotice nas telas que o usam", () => {
    const users = sources.filter((entry) =>
      entry.text.includes("emptyNotice={")
    );
    expect(users.length).toBeGreaterThan(3);
  });
});

describe("controle plantado do parágrafo à mão", () => {
  const hand = `<ListBlock emptyNotice={<p className="text-muted-foreground" role="status">Nenhum item.</p>} />`;
  const entry = (file: string) => ({ file, reason: "motivo" });

  it("reprova o arquivo novo que escreve o parágrafo à mão", () => {
    const problems = noResultProblems(
      [],
      [{ file: "src/a/novo.tsx", text: hand }]
    );
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("use <ListNoResult> de @/ui/list-notice");
  });

  it("reprova o parágrafo dentro de um fragmento, em várias linhas e com o role antes da classe", () => {
    const text = `<ListBlock\n  emptyNotice={\n    <>\n      <p\n        role="status"\n        className="text-muted-foreground"\n      >\n        Nenhum perfil.\n      </p>\n      <p className="text-support">Outra.</p>\n    </>\n  }\n/>`;
    expect(handwrittenNoResults(text)).toEqual([4]);
  });

  it("reprova o role escrito entre chaves", () => {
    expect(
      handwrittenNoResults(`<X emptyNotice={<p role={"status"}>Nenhum.</p>} />`)
    ).toEqual([1]);
  });

  it("não reprova a peça, o parágrafo sem o papel nem o parágrafo fora de emptyNotice", () => {
    expect(
      handwrittenNoResults(
        "<X emptyNotice={<ListNoResult>Nenhum.</ListNoResult>} />"
      )
    ).toEqual([]);
    expect(
      handwrittenNoResults(
        `<X emptyNotice={<><ListNoResult>a</ListNoResult><p className="text-support">b</p></>} />`
      )
    ).toEqual([]);
    expect(
      handwrittenNoResults(
        `<p className="text-muted-foreground" role="status">Não carregou.</p><X emptyNotice={<ListNoResult>a</ListNoResult>} />`
      )
    ).toEqual([]);
  });

  it("não reprova o bloco num comentário", () => {
    expect(
      handwrittenNoResults(
        `// <X emptyNotice={<p role="status">a</p>} />\n/* <X emptyNotice={<p role="status">a</p>} /> */`
      )
    ).toEqual([]);
  });

  it("reprova a entrada de um arquivo que já migrou", () => {
    expect(
      noResultProblems(
        [entry("a.tsx")],
        [{ file: "a.tsx", text: "<ListNoResult>a</ListNoResult>" }]
      )
    ).toHaveLength(1);
  });

  it("reprova a entrada de um arquivo que não existe mais", () => {
    expect(noResultProblems([entry("gone.tsx")], [])).toHaveLength(1);
  });

  it("reprova a entrada sem motivo", () => {
    expect(
      noResultProblems(
        [{ file: "a.tsx", reason: " " }],
        [{ file: "a.tsx", text: hand }]
      )
    ).toHaveLength(1);
  });

  it("reprova a lista fora de ordem ou com repetição", () => {
    const entries = [
      { file: "a.tsx", text: hand },
      { file: "b.tsx", text: hand },
    ];
    expect(
      noResultProblems([entry("b.tsx"), entry("a.tsx")], entries)
    ).toHaveLength(1);
    expect(
      noResultProblems(
        [entry("a.tsx"), entry("a.tsx"), entry("b.tsx")],
        entries
      )
    ).toHaveLength(1);
  });

  it("aceita a lista exata", () => {
    expect(
      noResultProblems([entry("a.tsx")], [{ file: "a.tsx", text: hand }])
    ).toEqual([]);
  });
});
