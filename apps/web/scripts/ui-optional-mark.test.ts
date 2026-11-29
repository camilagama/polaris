import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * DESIGN.md: the "Opcional" seal beside a field's label is the `OptionalMark` piece (`ui/optional-mark.tsx`), never
 * the word written by hand in a `<span>`. The rule reads the `.tsx` of `src/` (tests, the gallery, the offline lab and
 * `server/` excluded) and fails on the word `Opcional` as a JSX child (`>Opcional<`, or alone on its line) outside the
 * piece. Help text that merely starts with "Opcional:" is not the seal and is not read.
 *
 * `PENDING` is the closed list of the files that still write it by hand, each with the reason the file is held; it
 * only shrinks. An entry whose file no longer writes it, or is gone, fails too, so whoever migrates the file takes the
 * entry off.
 */
const web = fileURLToPath(new URL("..", import.meta.url));
const SRC = join(web, "src");

const PIECE = "src/ui/optional-mark.tsx";

interface Pending {
  file: string;
  reason: string;
}

export const PENDING: readonly Pending[] = [
  { file: "src/expenses/expense-fields.tsx", reason: "t2329" },
  { file: "src/inventory/stock-panel-fields.tsx", reason: "t2308" },
];

const TSX = /\.tsx$/;
const TEST_FILE = /\.test\.tsx$/;
const EXCLUDED_DIRS = ["ui-gallery", "offline-poc", "server"];
const COMMENT = /\/\*[\s\S]*?\*\/|(?:^|\s)\/\/[^\n]*/gm;
const AS_CHILD = />\s*Opcional\s*</;
const ALONE_ON_LINE = /^\s*Opcional\s*$/m;

const blankComments = (text: string) =>
  text.replace(COMMENT, (part) => part.replace(/[^\n]/g, " "));

/** True when the word `Opcional` is a JSX child of the text, which is how the seal was written by hand. */
export function writesSealByHand(source: string): boolean {
  const text = blankComments(source);
  return AS_CHILD.test(text) || ALONE_ON_LINE.test(text);
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      return EXCLUDED_DIRS.includes(name) ? [] : sourceFiles(path);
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

/** What is wrong between the closed list and the files: files off the list that write the seal, stale entries, order. */
export function pendingProblems(
  pending: readonly Pending[],
  entries: readonly { file: string; text: string }[]
): string[] {
  const listed = new Set(pending.map((entry) => entry.file));
  const writing = entries.filter(
    (entry) => entry.file !== PIECE && writesSealByHand(entry.text)
  );
  const writingFiles = new Set(writing.map((entry) => entry.file));
  const files = pending.map((entry) => entry.file);
  return [
    ...writing
      .filter((entry) => !listed.has(entry.file))
      .map(
        (entry) =>
          `${entry.file}: escreve "Opcional" à mão; use <OptionalMark /> (ui/optional-mark.tsx)`
      ),
    ...pending
      .filter((entry) => !writingFiles.has(entry.file))
      .map(
        (entry) =>
          `${entry.file}: entrada de PENDING (${entry.reason}) sem arquivo ou que já usa OptionalMark; tire-a da lista`
      ),
    ...pending
      .filter((entry) => entry.reason.trim() === "")
      .map((entry) => `${entry.file}: entrada de PENDING sem motivo`),
    ...(files.every(
      (file, index) => index === 0 || (files[index - 1] ?? "") < file
    )
      ? []
      : ["PENDING fora de ordem ou com repetição"]),
  ];
}

describe("selo Opcional do rótulo (OptionalMark)", () => {
  it("nenhum arquivo de src/ o escreve à mão e PENDING é exata", () => {
    expect(pendingProblems(PENDING, sources)).toEqual([]);
  });

  it("lê a árvore: a peça existe e os dois arquivos da lista ainda o escrevem", () => {
    const files = new Set(sources.map((entry) => entry.file));
    expect(files.has(PIECE)).toBe(true);
    for (const entry of PENDING) {
      expect(files.has(entry.file)).toBe(true);
    }
  });
});

describe("controle plantado da regra do selo", () => {
  const byHand = `<span className="font-normal text-muted-foreground">Opcional</span>`;
  const fresh = "src/x/new.tsx";

  it("reprova o <span>Opcional</span> num arquivo novo", () => {
    expect(
      pendingProblems([], [{ file: fresh, text: "<span>Opcional</span>" }])
    ).toHaveLength(1);
    expect(pendingProblems([], [{ file: fresh, text: byHand }])).toHaveLength(
      1
    );
  });

  it("reprova a palavra sozinha na linha, como a quebra do formatador a deixa", () => {
    const wrapped = `<span className="a">\n  Opcional\n</span>`;
    expect(pendingProblems([], [{ file: fresh, text: wrapped }])).toHaveLength(
      1
    );
  });

  it("aceita <OptionalMark />", () => {
    expect(
      pendingProblems([], [{ file: fresh, text: "Motivo <OptionalMark />" }])
    ).toEqual([]);
  });

  it("não lê ajuda que começa com Opcional: nem comentário", () => {
    expect(writesSealByHand(`help="Opcional: só sugere o valor."`)).toBe(false);
    expect(writesSealByHand(`/** "Opcional" beside the label. */`)).toBe(false);
    expect(writesSealByHand("// <span>Opcional</span>")).toBe(false);
  });

  it("não cobra a peça de escrever a palavra", () => {
    expect(pendingProblems([], [{ file: PIECE, text: byHand }])).toEqual([]);
  });

  it("reprova a entrada de um arquivo que já migrou e a de um que não existe mais", () => {
    const entry = [{ file: fresh, reason: "t1" }];
    expect(
      pendingProblems(entry, [{ file: fresh, text: "<OptionalMark />" }])
    ).toHaveLength(1);
    expect(pendingProblems(entry, [])).toHaveLength(1);
  });

  it("aceita a entrada que ainda o escreve, com motivo", () => {
    expect(
      pendingProblems(
        [{ file: fresh, reason: "t1" }],
        [{ file: fresh, text: byHand }]
      )
    ).toEqual([]);
  });

  it("reprova a entrada sem motivo", () => {
    expect(
      pendingProblems(
        [{ file: fresh, reason: " " }],
        [{ file: fresh, text: byHand }]
      )
    ).toHaveLength(1);
  });

  it("reprova a lista fora de ordem ou com repetição", () => {
    const a = { file: "src/x/a.tsx", text: byHand };
    const b = { file: "src/x/b.tsx", text: byHand };
    const entryA = { file: a.file, reason: "t1" };
    const entryB = { file: b.file, reason: "t1" };
    expect(pendingProblems([entryB, entryA], [a, b])).toHaveLength(1);
    expect(pendingProblems([entryA, entryA, entryB], [a, b])).toHaveLength(1);
    expect(pendingProblems([entryA, entryB], [a, b])).toEqual([]);
  });

  it("não lê os arquivos de teste", () => {
    expect(TEST_FILE.test("optional-mark.test.tsx")).toBe(true);
    expect(TEST_FILE.test("optional-mark.tsx")).toBe(false);
  });
});
