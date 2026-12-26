import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * The muted line that says what the screen is doing is the `StatusLine` of `src/ui/status-line.tsx`, which writes the
 * status role and the tone once. A `<p>` with `role="status"` and the class `text-muted-foreground`, written by hand,
 * is a copy of the piece; the guard also takes that class with the `text-pretty` the piece writes, in either order,
 * and with the `[overflow-wrap:anywhere]` it writes last. A paragraph with another class (`text-support`, `text-sm`,
 * spacing) is another size on the screen and is not read. The rule reads the `.tsx` of `src/` (tests excluded) and a
 * control case is planted for each way to break it.
 *
 * `EXCEPTIONS` is the closed list of the files that may keep the paragraph by hand, each with why. An entry whose
 * file no longer writes the paragraph, or is gone, fails too, so the list only shrinks.
 */
const web = fileURLToPath(new URL("..", import.meta.url));
const SRC = join(web, "src");
const PIECE = "src/ui/status-line.tsx";

export const EXCEPTIONS: readonly { file: string; reason: string }[] = [];

const TSX = /\.tsx$/;
const TEST_FILE = /\.test\.tsx$/;
const PARAGRAPH = /<p(?=[\s>/])/g;
const STATUS_ROLE =
  /\brole\s*=\s*(?:"status"|'status'|\{\s*["'`]status["'`]\s*\})/;
const MUTED_TOKENS =
  "(?:(?:text-pretty )?text-muted-foreground|text-muted-foreground text-pretty)(?: \\[overflow-wrap:anywhere\\])?";
const MUTED_CLASS = new RegExp(
  `\\bclassName\\s*=\\s*(?:"(?:${MUTED_TOKENS})"|'(?:${MUTED_TOKENS})'|\\{\\s*["'\`](?:${MUTED_TOKENS})["'\`]\\s*\\})`
);

/** Comments become spaces (newlines stay), so a commented block is not read and the lines keep their numbers. */
const blankComments = (text: string) =>
  text.replace(/\/\*[\s\S]*?\*\/|(?:^|\s)\/\/[^\n]*/gm, (part) =>
    part.replace(/[^\n]/g, " ")
  );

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

/** The lines of the `<p>` that has `role="status"` and exactly the class `text-muted-foreground` (with or without the `text-pretty` the piece writes, in either order, and the `[overflow-wrap:anywhere]` it writes last), whatever else (an `id`) it carries. */
export function handwrittenStatusLines(source: string): number[] {
  const text = blankComments(source);
  const lines: number[] = [];
  for (const paragraph of text.matchAll(PARAGRAPH)) {
    const end = tagEnd(text, paragraph.index + 2);
    const tag = text.slice(paragraph.index, end === -1 ? text.length : end);
    if (STATUS_ROLE.test(tag) && MUTED_CLASS.test(tag)) {
      lines.push(text.slice(0, paragraph.index).split("\n").length);
    }
  }
  return lines;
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
export function statusLineProblems(
  exceptions: readonly { file: string; reason: string }[],
  entries: readonly { file: string; text: string }[]
): string[] {
  const listed = new Set(exceptions.map((entry) => entry.file));
  const faulty = entries.filter(
    (entry) =>
      entry.file !== PIECE && handwrittenStatusLines(entry.text).length > 0
  );
  const withParagraph = new Set(faulty.map((entry) => entry.file));
  const known = new Set(entries.map((entry) => entry.file));
  const files = exceptions.map((entry) => entry.file);
  return [
    ...faulty
      .filter((entry) => !listed.has(entry.file))
      .map(
        (entry) =>
          `${entry.file}: <p role="status" className="text-muted-foreground"> escrito à mão (linha ${handwrittenStatusLines(entry.text).join(", ")}); use <StatusLine> de @/ui/status-line`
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

describe("a linha de status apagada (StatusLine)", () => {
  it("nenhum arquivo de src/ escreve o parágrafo à mão, e EXCEPTIONS é exata", () => {
    expect(statusLineProblems(EXCEPTIONS, sources)).toEqual([]);
  });

  it("a peça existe e escreve o papel de status e o tom", () => {
    const piece = sources.find((entry) => entry.file === PIECE);
    expect(piece?.text).toContain("export function StatusLine");
    expect(handwrittenStatusLines(piece?.text ?? "")).toHaveLength(1);
  });

  it("o teste vê parágrafos de status nas telas", () => {
    const users = sources.filter((entry) =>
      entry.text.includes('role="status"')
    );
    expect(users.length).toBeGreaterThan(10);
  });
});

describe("controle plantado do parágrafo à mão", () => {
  const hand = `<p className="text-muted-foreground" role="status">Salvando…</p>`;
  const entry = (file: string) => ({ file, reason: "motivo" });

  it("reprova o arquivo novo que escreve o parágrafo à mão", () => {
    const problems = statusLineProblems(
      [],
      [{ file: "src/a/novo.tsx", text: hand }]
    );
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("use <StatusLine> de @/ui/status-line");
  });

  it("reprova o parágrafo com id, em várias linhas e com o role antes da classe", () => {
    const text = `<div>\n  <p\n    role="status"\n    id={ID}\n    className="text-muted-foreground"\n  >\n    Pronto.\n  </p>\n</div>`;
    expect(handwrittenStatusLines(text)).toEqual([2]);
  });

  it("reprova a cópia da peça com text-pretty à frente da classe", () => {
    expect(
      handwrittenStatusLines(
        `<p className="text-pretty text-muted-foreground" role="status">a</p>`
      )
    ).toEqual([1]);
  });

  it("reprova a cópia da peça com text-pretty depois da classe", () => {
    expect(
      handwrittenStatusLines(
        `<p className="text-muted-foreground text-pretty" role="status">a</p>`
      )
    ).toEqual([1]);
  });

  it("reprova a cópia da peça com a quebra de palavra longa no fim", () => {
    expect(
      handwrittenStatusLines(
        `<p className="text-pretty text-muted-foreground [overflow-wrap:anywhere]" role="status">a</p>`
      )
    ).toEqual([1]);
  });

  it("reprova o role e a classe escritos entre chaves", () => {
    expect(
      handwrittenStatusLines(
        `<p role={"status"} className={"text-muted-foreground"}>a</p>`
      )
    ).toEqual([1]);
  });

  it("reprova o role e a classe escritos com aspas simples", () => {
    expect(
      handwrittenStatusLines(
        `<p role='status' className='text-muted-foreground'>a</p>`
      )
    ).toEqual([1]);
  });

  it("reprova o role e a classe escritos com crase entre chaves", () => {
    expect(
      handwrittenStatusLines(
        "<p role={`status`} className={`text-muted-foreground`}>a</p>"
      )
    ).toEqual([1]);
  });

  it("reprova o role e a classe entre chaves com aspas simples", () => {
    expect(
      handwrittenStatusLines(
        "<p role={'status'} className={'text-muted-foreground'}>a</p>"
      )
    ).toEqual([1]);
  });

  it("não reprova a letra menor: text-support, text-sm ou outra classe junto", () => {
    expect(
      handwrittenStatusLines(
        `<p className="text-muted-foreground text-support" role="status">a</p>`
      )
    ).toEqual([]);
    expect(
      handwrittenStatusLines(
        `<p className="text-support" role="status">a</p>\n<p className="text-muted-foreground text-sm" role="status">b</p>\n<p className="m-0 text-muted-foreground" role="status">c</p>`
      )
    ).toEqual([]);
  });

  it("não reprova o parágrafo sem o papel, sem a classe, a peça nem um comentário", () => {
    expect(
      handwrittenStatusLines(`<p className="text-muted-foreground">a</p>`)
    ).toEqual([]);
    expect(handwrittenStatusLines(`<p role="status">a</p>`)).toEqual([]);
    expect(handwrittenStatusLines("<StatusLine>a</StatusLine>")).toEqual([]);
    expect(handwrittenStatusLines(`// ${hand}\n/* ${hand} */`)).toEqual([]);
  });

  it("não reprova a própria peça", () => {
    expect(statusLineProblems([], [{ file: PIECE, text: hand }])).toEqual([]);
  });

  it("reprova a entrada de um arquivo que já migrou", () => {
    expect(
      statusLineProblems(
        [entry("a.tsx")],
        [{ file: "a.tsx", text: "<StatusLine>a</StatusLine>" }]
      )
    ).toHaveLength(1);
  });

  it("reprova a entrada de um arquivo que não existe mais", () => {
    expect(statusLineProblems([entry("gone.tsx")], [])).toHaveLength(1);
  });

  it("reprova a entrada sem motivo", () => {
    expect(
      statusLineProblems(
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
      statusLineProblems([entry("b.tsx"), entry("a.tsx")], entries)
    ).toHaveLength(1);
    expect(
      statusLineProblems(
        [entry("a.tsx"), entry("a.tsx"), entry("b.tsx")],
        entries
      )
    ).toHaveLength(1);
  });

  it("aceita a lista exata", () => {
    expect(
      statusLineProblems([entry("a.tsx")], [{ file: "a.tsx", text: hand }])
    ).toEqual([]);
  });
});
