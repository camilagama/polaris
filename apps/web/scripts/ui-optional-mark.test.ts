import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { braceRanges, jsxTagEnd } from "./jsx-tag-end";

/**
 * DESIGN.md: the "Opcional" seal beside a field's label is the `OptionalMark` piece (`ui/optional-mark.tsx`), never
 * the word written by hand in a `<span>`. The rule reads the `.tsx` of `src/` (tests, the gallery, the offline lab and
 * `server/` excluded) and fails on the word `Opcional` outside the piece as a JSX child (`>Opcional<`, alone on its
 * line, or as an expression: `{"Opcional"}`, `{'Opcional'}`, a template without `${}`) and as the whole value of a
 * `label` or `title` prop (`label="Opcional"`, `title={"Opcional"}`): `label` is the prop that carries a field's name
 * in `catalog/product-fields.tsx` and `sales/sale-fields.tsx`, and `title` names a section or a dialog. Help text that merely starts with "Opcional:" is not the seal and is not read.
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
const AS_EXPRESSION = /(?<!=\s*)\{\s*(["'`])Opcional\1\s*\}/;
const LABEL_PROPS = new Set(["label", "title"]);
const PLAIN_OPTIONAL = /^(?:(["'])Opcional\1|\{\s*(["'`])Opcional\2\s*\})$/;
const TAG_OPEN = /<[A-Za-z][\w.]*(?=[\s/>])/g;
const ATTRIBUTE_START = /[A-Za-z_:]/;
const ASSIGN = /^\s*=\s*/;
const ATTRIBUTE_NAME = /^[\w:-]+/;

const blankComments = (text: string) =>
  text.replace(COMMENT, (part) => part.replace(/[^\n]/g, " "));

/** The `name` and the raw value of each attribute of one tag at its own level: a `label="..."` inside the string or the expression of another attribute is not read. */
function ownAttributes(tag: string): { name: string; value: string }[] {
  const closes = new Map(
    braceRanges(tag).map(([open, close]) => [open, close])
  );
  const found: { name: string; value: string }[] = [];
  let cursor = 0;
  while (cursor < tag.length) {
    const ch = tag[cursor] ?? "";
    const name = ATTRIBUTE_START.test(ch)
      ? ATTRIBUTE_NAME.exec(tag.slice(cursor))?.[0]
      : undefined;
    if (name === undefined) {
      cursor += 1;
      continue;
    }
    cursor += name.length;
    const assign = ASSIGN.exec(tag.slice(cursor))?.[0];
    if (assign === undefined) {
      continue;
    }
    cursor += assign.length;
    const open = tag[cursor] ?? "";
    let end = cursor + 1;
    if (open === "{") {
      end = (closes.get(cursor) ?? tag.length) + 1;
    } else if (open === '"' || open === "'") {
      const close = tag.indexOf(open, cursor + 1);
      end = close === -1 ? tag.length : close + 1;
    }
    found.push({ name, value: tag.slice(cursor, end) });
    cursor = end;
  }
  return found;
}

/** True when a tag of the text carries `Opcional` alone as the value of its `label` or `title` prop; the end of each tag comes from `jsxTagEnd`, so a `>` in a string or a handler before the prop does not cut it. */
function hasOptionalLabelProp(text: string): boolean {
  for (const open of text.matchAll(TAG_OPEN)) {
    const from = open.index + open[0].length;
    const tag = text.slice(from, jsxTagEnd(text, from) + 1);
    if (
      ownAttributes(tag).some(
        (attribute) =>
          LABEL_PROPS.has(attribute.name) &&
          PLAIN_OPTIONAL.test(attribute.value)
      )
    ) {
      return true;
    }
  }
  return false;
}

/** True when the word `Opcional` is written by hand as the seal: a JSX child (text or expression) or the whole value of a label prop. */
export function writesSealByHand(source: string): boolean {
  const text = blankComments(source);
  return (
    AS_CHILD.test(text) ||
    ALONE_ON_LINE.test(text) ||
    AS_EXPRESSION.test(text) ||
    hasOptionalLabelProp(text)
  );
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

  it("reprova a palavra escrita como expressão: aspas duplas, simples e template sem interpolação", () => {
    for (const child of [
      `{"Opcional"}`,
      `{'Opcional'}`,
      "{`Opcional`}",
      `{ "Opcional" }`,
    ]) {
      expect(
        pendingProblems(
          [],
          [{ file: fresh, text: `<span className="a">${child}</span>` }]
        )
      ).toHaveLength(1);
    }
  });

  it("não reprova a expressão que não é só a palavra", () => {
    expect(
      writesSealByHand(["<span>{`Opcional ", "$", "{x}`}</span>"].join(""))
    ).toBe(false);
    expect(writesSealByHand(`<span>{"Opcional: só sugere"}</span>`)).toBe(
      false
    );
    expect(writesSealByHand(`<span>{cond ? "Sim" : "Não"}</span>`)).toBe(false);
  });

  it("reprova Opcional como valor de label ou title, com ou sem chaves", () => {
    for (const prop of [
      `label="Opcional"`,
      `label='Opcional'`,
      `label={"Opcional"}`,
      "label={`Opcional`}",
      `title="Opcional"`,
      `title={'Opcional'}`,
    ]) {
      expect(
        pendingProblems(
          [],
          [{ file: fresh, text: `<TextField id="a" ${prop} />` }]
        )
      ).toHaveLength(1);
    }
  });

  it("acha a prop de rótulo depois de um > dentro de string ou de handler", () => {
    expect(
      writesSealByHand(`<TextField hint="a > b" label="Opcional" />`)
    ).toBe(true);
    expect(
      writesSealByHand(
        `<TextField onChange={() => go(a > b)} title="Opcional" />`
      )
    ).toBe(true);
    expect(
      writesSealByHand(`<Field\n  hint="a > b"\n  label="Opcional"\n/>`)
    ).toBe(true);
  });

  it("não reprova label ou title que não é só a palavra, nem outra prop", () => {
    expect(writesSealByHand(`<TextField label="Motivo Opcional" />`)).toBe(
      false
    );
    expect(writesSealByHand(`<TextField label="Opcional: só sugere" />`)).toBe(
      false
    );
    expect(writesSealByHand(`<TextField help="Opcional" />`)).toBe(false);
    expect(writesSealByHand(`<TextField help={"Opcional"} />`)).toBe(false);
    expect(writesSealByHand(`<TextField aria-label="Opcional" />`)).toBe(false);
    expect(writesSealByHand(`<TextField hint='label="Opcional"' />`)).toBe(
      false
    );
    expect(
      writesSealByHand(`<TextField render={<b label="Opcional" />} />`)
    ).toBe(true);
    expect(writesSealByHand(`const label = "Opcional";`)).toBe(false);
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
