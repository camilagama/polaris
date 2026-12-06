import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * A centred sentence in the muted tone (what a list says when it has nothing to show) is written once, by
 * `NoResultNotice` (`ListNoticeBody` with `ListNoResult`) or `StatusLine` in `src/ui/`. A `<p>` that centres its text and carries
 * `text-muted-foreground` or `SUPPORT_CLASS` is the copy those pieces replaced. The rule reads the `.tsx` of `src/`
 * (tests, `ui/`, `ui-gallery/`, `offline-poc/` and `server/` excluded) and a control case is planted for each way to
 * break it.
 *
 * It reads only the opening tag of the `<p>`: a `className` built outside the tag, or the classes in a helper the tag
 * calls, are not seen.
 *
 * `EXCEPTIONS` is the closed list of the files that may keep the paragraph by hand, each with how many times and why.
 * An entry whose file writes another number, no longer writes it, or is gone fails too, so the list only shrinks.
 */
const web = fileURLToPath(new URL("..", import.meta.url));
const SRC = join(web, "src");

interface Exception {
  count: number;
  file: string;
  reason: string;
}

export const EXCEPTIONS: readonly Exception[] = [
  {
    count: 1,
    file: "src/expenses/expense-fields.tsx",
    reason:
      "note with a reserved height that the skeleton repeats; changing it moves the layout",
  },
  {
    count: 1,
    file: "src/home/home-figures.tsx",
    reason: "empty state of the ranking; goes when Home uses StatusLine",
  },
  {
    count: 1,
    file: "src/offline/attention-panel.tsx",
    reason: "it is the AttentionStateCard piece itself",
  },
  {
    count: 1,
    file: "src/sign-in/entry-ui.tsx",
    reason: "HelpLine, a help hint and not an empty state",
  },
];

const TSX = /\.tsx$/;
const TEST_FILE = /\.test\.tsx$/;
const SKIPPED_DIRS = new Set([
  "src/offline-poc",
  "src/server",
  "src/ui",
  "src/ui-gallery",
]);
const SKIPPED_FILE = /^src\/(?:ui|ui-gallery|offline-poc|server)\//;
const PARAGRAPH = /<p(?=[\s>/])/g;
const CENTRED = /(?<![\w-])(?:text-center|place-items-center)(?![\w-])/;
const SUPPORT_TONE =
  /(?<![\w-])(?:text-muted-foreground|SUPPORT_CLASS)(?![\w-])/;

// a string is matched first so a `/*` or a `//` inside it (`accept="image/*"`, a URL) does not start a comment
const COMMENT_OR_STRING =
  /("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`)|\/\*[\s\S]*?\*\/|(?:^|\s)\/\/[^\n]*/gm;

/** Comments become spaces (newlines stay), so a commented paragraph is not read and the lines keep their numbers. */
const blankComments = (text: string) =>
  text.replace(
    COMMENT_OR_STRING,
    (part, quoted?: string) => quoted ?? part.replace(/[^\n]/g, " ")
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

/** The lines of the `<p>` that centres its text and takes the muted tone: the sentence of an empty list, by hand. */
export function handwrittenSentences(source: string): number[] {
  const text = blankComments(source);
  const lines: number[] = [];
  for (const paragraph of text.matchAll(PARAGRAPH)) {
    const end = tagEnd(text, paragraph.index + 2);
    const tag = text.slice(paragraph.index, end === -1 ? text.length : end);
    if (CENTRED.test(tag) && SUPPORT_TONE.test(tag)) {
      lines.push(text.slice(0, paragraph.index).split("\n").length);
    }
  }
  return lines;
}

/** Whether the rule reads this `.tsx`: tests and `ui/`, `ui-gallery/`, `offline-poc/` and `server/` are accepted without being read. */
export const isScanned = (file: string) =>
  TSX.test(file) && !TEST_FILE.test(file) && !SKIPPED_FILE.test(file);

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    const rel = relative(web, path).replaceAll("\\", "/");
    if (statSync(path).isDirectory()) {
      return SKIPPED_DIRS.has(rel) ? [] : sourceFiles(path);
    }
    return isScanned(rel) ? [path] : [];
  });
}

const sources = sourceFiles(SRC)
  .map((path) => ({
    file: relative(web, path).replaceAll("\\", "/"),
    text: readFileSync(path, "utf8"),
  }))
  .sort((a, b) => a.file.localeCompare(b.file));

/** What is wrong between the closed list and the files: a paragraph by hand off the list, a wrong count, a missing file, order, repeats and an empty reason. */
export function sentenceProblems(
  exceptions: readonly Exception[],
  entries: readonly { file: string; text: string }[]
): string[] {
  const counts = new Map(
    entries.map((entry) => [entry.file, handwrittenSentences(entry.text)])
  );
  const listed = new Map(exceptions.map((entry) => [entry.file, entry.count]));
  const files = exceptions.map((entry) => entry.file);
  return [
    ...entries
      .filter(
        (entry) =>
          (counts.get(entry.file)?.length ?? 0) > 0 && !listed.has(entry.file)
      )
      .map(
        (entry) =>
          `${entry.file}: <p> centrado com a cor de apoio escrito à mão (linha ${(counts.get(entry.file) ?? []).join(", ")}); use <NoResultNotice> ou <StatusLine> de @/ui`
      ),
    ...exceptions
      .filter((entry) => !counts.has(entry.file))
      .map(
        (entry) =>
          `${entry.file}: entrada de EXCEPTIONS sem arquivo; tire-a da lista`
      ),
    ...exceptions
      .filter(
        (entry) =>
          counts.has(entry.file) &&
          counts.get(entry.file)?.length !== entry.count
      )
      .map(
        (entry) =>
          `${entry.file}: EXCEPTIONS diz ${entry.count}, o arquivo escreve ${counts.get(entry.file)?.length}; acerte o número ou tire a entrada`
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

describe("a frase centrada em cor de apoio (ListNoResult e StatusLine)", () => {
  it("nenhum .tsx de src/ escreve o parágrafo à mão fora de EXCEPTIONS, e a lista é exata", () => {
    expect(sentenceProblems(EXCEPTIONS, sources)).toEqual([]);
  });

  it("as peças existem e a StatusLine escreve o papel de status", () => {
    const notice = readUi("list-notice.tsx");
    expect(notice).toContain("export function ListNoResult");
    expect(notice).toContain("export function ListNoticeBody");
    expect(notice).toContain("export function NoResultNotice");
    expect(readUi("status-line.tsx")).toContain('role="status"');
  });

  it("o teste lê as telas: acha parágrafos e pula ui/, ui-gallery/, offline-poc/ e server/", () => {
    expect(sources.length).toBeGreaterThan(100);
    expect(sources.filter((entry) => SKIPPED_FILE.test(entry.file))).toEqual(
      []
    );
    expect(
      sources.some(
        (entry) => entry.file === "src/catalog/public-catalog-panels.tsx"
      )
    ).toBe(true);
  });
});

function readUi(name: string): string {
  return readFileSync(join(SRC, "ui", name), "utf8");
}

describe("controle plantado do parágrafo à mão", () => {
  const hand = `<p className="text-center text-muted-foreground">x</p>`;
  const entry = (file: string, count = 1): Exception => ({
    count,
    file,
    reason: "motivo",
  });

  it("reprova o arquivo fora da lista que escreve o parágrafo à mão", () => {
    const problems = sentenceProblems(
      [],
      [{ file: "src/a/novo.tsx", text: hand }]
    );
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("use <NoResultNotice> ou <StatusLine>");
  });

  it("reprova a classe montada com cn e SUPPORT_CLASS", () => {
    expect(
      handwrittenSentences(
        `<p className={cn("text-center", SUPPORT_CLASS)}>x</p>`
      )
    ).toEqual([1]);
  });

  it("reprova a tag em várias linhas com outro atributo dentro", () => {
    const text = `<div>\n  <p\n    id="a"\n    className="px-4 text-center\n      text-muted-foreground"\n    role="status"\n  >\n    x\n  </p>\n</div>`;
    expect(handwrittenSentences(text)).toEqual([2]);
  });

  it("reprova place-items-center", () => {
    expect(
      handwrittenSentences(
        `<p className="grid place-items-center text-muted-foreground">x</p>`
      )
    ).toEqual([1]);
  });

  it("reprova o centro com variante de largura", () => {
    expect(
      handwrittenSentences(
        `<p className="sm:text-center text-muted-foreground">x</p>`
      )
    ).toEqual([1]);
  });

  it("conta cada parágrafo, na linha dele", () => {
    expect(handwrittenSentences(`${hand}\n<p>y</p>\n${hand}`)).toEqual([1, 3]);
  });

  it("não reprova o centro sem a cor de apoio nem a cor de apoio sem o centro", () => {
    expect(handwrittenSentences(`<p className="text-center">x</p>`)).toEqual(
      []
    );
    expect(
      handwrittenSentences(`<p className="text-center text-foreground">x</p>`)
    ).toEqual([]);
    expect(handwrittenSentences("<p className={SUPPORT_CLASS}>x</p>")).toEqual(
      []
    );
    expect(
      handwrittenSentences(`<p className="text-muted-foreground">x</p>`)
    ).toEqual([]);
  });

  it("não confunde outra classe com text-center nem com a cor de apoio", () => {
    expect(
      handwrittenSentences(
        `<p className="text-centered text-muted-foreground-2">x</p>`
      )
    ).toEqual([]);
  });

  it("não reprova outra tag que comece com p", () => {
    expect(
      handwrittenSentences(
        `<pre className="text-center text-muted-foreground">x</pre>`
      )
    ).toEqual([]);
  });

  it("não reprova o parágrafo num comentário", () => {
    expect(handwrittenSentences(`// ${hand}\n/* ${hand} */`)).toEqual([]);
  });

  it("não confunde o /* de uma string com o começo de um comentário", () => {
    const text = `<input accept="image/*" />\n${hand}\n/* fim */`;
    expect(handwrittenSentences(text)).toEqual([2]);
  });

  it.each([`<input accept='image/*' />`, "<input accept={`image/*`} />"])(
    "não confunde o texto de uma string com comentário: %s",
    (head) => {
      expect(handwrittenSentences(`${head}\n${hand}\n/* fim */`)).toEqual([2]);
    }
  );

  it("não confunde o // dentro de uma string com comentário de linha", () => {
    expect(handwrittenSentences(`{" // x"} ${hand}`)).toEqual([1]);
  });

  it("ainda pula o comentário que vem depois de uma string", () => {
    expect(
      handwrittenSentences(`const a = "x"; /* ${hand} */\n// ${hand}`)
    ).toEqual([]);
  });

  describe("o que a regra lê pelo caminho", () => {
    const read = (file: string) => {
      const entries = [{ file, text: hand }].filter((item) =>
        isScanned(item.file)
      );
      return sentenceProblems([], entries);
    };

    it.each(["src/ui/", "src/ui-gallery/", "src/offline-poc/", "src/server/"])(
      "aceita o parágrafo à mão em %s",
      (dir) => {
        expect(read(`${dir}aviso.tsx`)).toEqual([]);
      }
    );

    it("aceita o parágrafo à mão num .test.tsx", () => {
      expect(read("src/stock/lista.test.tsx")).toEqual([]);
    });

    it("pega o parágrafo à mão num caminho de tela comum", () => {
      expect(read("src/stock/lista.tsx")).toHaveLength(1);
    });
  });

  it("reprova a entrada de um arquivo que já migrou", () => {
    expect(
      sentenceProblems(
        [entry("a.tsx")],
        [{ file: "a.tsx", text: "<StatusLine>x</StatusLine>" }]
      )
    ).toHaveLength(1);
  });

  it("reprova a entrada com o número errado, para mais e para menos", () => {
    const entries = [{ file: "a.tsx", text: `${hand}\n${hand}` }];
    expect(sentenceProblems([entry("a.tsx", 1)], entries)).toHaveLength(1);
    expect(sentenceProblems([entry("a.tsx", 3)], entries)).toHaveLength(1);
  });

  it("reprova a entrada de um arquivo que não existe mais", () => {
    expect(sentenceProblems([entry("gone.tsx")], [])).toHaveLength(1);
  });

  it("reprova a entrada sem motivo", () => {
    expect(
      sentenceProblems(
        [{ count: 1, file: "a.tsx", reason: " " }],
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
      sentenceProblems([entry("b.tsx"), entry("a.tsx")], entries)
    ).toHaveLength(1);
    expect(
      sentenceProblems(
        [entry("a.tsx"), entry("a.tsx"), entry("b.tsx")],
        entries
      )
    ).not.toEqual([]);
  });

  it("aceita a lista exata", () => {
    expect(
      sentenceProblems([entry("a.tsx")], [{ file: "a.tsx", text: hand }])
    ).toEqual([]);
  });
});
