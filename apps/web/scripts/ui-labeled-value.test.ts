import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * The pair "13 px label over the value" is the `LabeledValue` piece (`ui/labeled-value.tsx`), never
 * `<dt className="text-muted-foreground text-support">` written by hand, nor `<dt className="text-muted-foreground">`
 * (the same 13 px when the `dl` sets `text-support`), nor the same pair spelled with the constant
 * (`<dt className={SUPPORT_CLASS}>`, `<dt className={cn(SUPPORT_CLASS, "font-medium")}>`). The rule does not read the `dl`, so a `dt` of a `dl` with another
 * size goes in `PENDING` with the reason. The rule reads the `.tsx` of `src/` (tests, `ui/`, the
 * gallery, the offline lab and `server/` excluded) and fails on any of these markups, with a line break or another attribute allowed
 * inside the `<dt ...>`, in a file that is not in `PENDING`.
 *
 * `PENDING` is the closed list of the files that still write it by hand, with how many times and why the file is held;
 * it only shrinks. An entry whose file no longer writes it, writes it a different number of times, or is gone fails
 * too, so whoever migrates the file takes the entry off.
 */
const web = fileURLToPath(new URL("..", import.meta.url));
const SRC = join(web, "src");

const PIECE = "src/ui/labeled-value.tsx";

interface Pending {
  count: number;
  file: string;
  reason: string;
}

export const PENDING: readonly Pending[] = [
  {
    file: "src/dashboard/result-chart.tsx",
    count: 2,
    reason: "legenda do gráfico, sem `dd`",
  },
  {
    file: "src/organization/closed-store-page.tsx",
    count: 2,
    reason: "grade de duas colunas com o `dd` ao lado, não o par em cima de",
  },
  {
    file: "src/sales/confirmed-sale-parts.tsx",
    count: 2,
    reason:
      "o `dd` leva `text-sm` e a taxa desconhecida; as linhas do recibo põem rótulo e valor lado a lado",
  },
  {
    file: "src/sales/customer-summary.tsx",
    count: 1,
    reason: "Indicator com padding e `font-medium` próprios de coluna",
  },
  {
    file: "src/sales/sale-customer-panel.tsx",
    count: 2,
    reason: "o `dd` leva o foco e o botão de repetir",
  },
  {
    file: "src/sales/sale-receipt.tsx",
    count: 2,
    reason: "o recibo é desenho próprio, `OWN_DESIGN`",
  },
  {
    file: "src/sales/sale-summary-panel.tsx",
    count: 1,
    reason:
      "linha do total: rótulo e valor lado a lado, `Money` grande no `dd`",
  },
  {
    file: "src/subscription/subscription-parts.tsx",
    count: 1,
    reason: "o `dd` leva `font-medium tabular-nums` e `MoneyText`",
  },
];

const TSX = /\.tsx$/;
const TEST_FILE = /\.test\.tsx$/;
const EXCLUDED_PREFIXES = [
  "src/ui/",
  "src/ui-gallery/",
  "src/offline-poc/",
  "src/server/",
];
const COMMENT = /\/\*[\s\S]*?\*\/|(?:^|\s)\/\/[^\n]*/gm;
const DT_START = /<dt\b/g;
const EXACT_LITERAL = /^"text-muted-foreground(?: text-support)?"$/;
const SUPPORT_IN_EXPRESSION = /\bSUPPORT_CLASS\b/;
const ATTRIBUTE_NAME = /[^\s=>/{}"']+/y;
const QUOTES = new Set(['"', "'", "`"]);

/** Index just past the quoted text that opens at `from`; inside braces it is JS, where a backslash escapes the next character. */
function skipQuoted(text: string, from: number, js: boolean): number {
  const quote = text[from];
  let at = from + 1;
  while (at < text.length && text[at] !== quote) {
    at += js && text[at] === "\\" ? 2 : 1;
  }
  return at + 1;
}

/** Index just past the `{...}` that opens at `from`, at any depth, or -1 when it never closes. */
function skipBraces(text: string, from: number): number {
  let depth = 0;
  let at = from;
  while (at < text.length) {
    const char = text[at] ?? "";
    if (QUOTES.has(char)) {
      at = skipQuoted(text, at, true);
      continue;
    }
    if (char === "{") {
      depth += 1;
    } else if (char === "}") {
      depth -= 1;
      if (depth === 0) {
        return at + 1;
      }
    }
    at += 1;
  }
  return -1;
}

/** The text of the `className` value of the `<dt` that opens at `from`, or null when it has none. Throws when the tag cannot be read to its `>`. */
function dtClassValue(
  text: string,
  from: number,
  where: string
): string | null {
  const unreadable = () => {
    const line = text.slice(0, from).split("\n").length;
    return new Error(`não consegui ler a tag em ${where}:${line}`);
  };
  let at = from;
  let value: string | null = null;
  while (at < text.length) {
    const char = text[at] ?? "";
    if (char === ">") {
      return value;
    }
    if (char === "{") {
      const end = skipBraces(text, at);
      if (end < 0) {
        throw unreadable();
      }
      at = end;
      continue;
    }
    ATTRIBUTE_NAME.lastIndex = at;
    const name = ATTRIBUTE_NAME.exec(text)?.[0];
    if (name === undefined) {
      at += 1;
      continue;
    }
    at += name.length;
    if (text[at] !== "=") {
      continue;
    }
    at += 1;
    const open = text[at] ?? "";
    if (!QUOTES.has(open) && open !== "{") {
      continue;
    }
    const end =
      open === "{" ? skipBraces(text, at) : skipQuoted(text, at, false);
    if (end < 0) {
      throw unreadable();
    }
    if (name === "className") {
      value = text.slice(at, end);
    }
    at = end;
  }
  throw unreadable();
}

const isByHand = (value: string | null) =>
  value !== null &&
  (EXACT_LITERAL.test(value) ||
    (value.startsWith("{") && SUPPORT_IN_EXPRESSION.test(value)));

const blankComments = (text: string) =>
  text.replace(COMMENT, (part) => part.replace(/[^\n]/g, " "));

const isExcluded = (file: string) =>
  EXCLUDED_PREFIXES.some((prefix) => file.startsWith(prefix));

/** How many times the text writes the label markup by hand (comments not read). Throws when a `<dt` tag cannot be read. */
export function handWrittenCount(source: string, where = "texto"): number {
  const text = blankComments(source);
  return [...text.matchAll(DT_START)].filter((match) =>
    isByHand(dtClassValue(text, match.index + match[0].length, where))
  ).length;
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      const file = `${relative(web, path).replaceAll("\\", "/")}/`;
      return isExcluded(file) ? [] : sourceFiles(path);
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

/** What is wrong between the closed list and the files: files off the list that write the markup, stale or miscounted entries, empty reasons, order. */
export function pendingProblems(
  pending: readonly Pending[],
  entries: readonly { file: string; text: string }[]
): string[] {
  const counts = new Map(
    entries
      .filter((entry) => !isExcluded(entry.file))
      .map(
        (entry) =>
          [entry.file, handWrittenCount(entry.text, entry.file)] as const
      )
      .filter(([, count]) => count > 0)
  );
  const listed = new Set(pending.map((entry) => entry.file));
  const files = pending.map((entry) => entry.file);
  return [
    ...[...counts.keys()]
      .filter((file) => !listed.has(file))
      .map(
        (file) =>
          `${file}: o rótulo de 13 px sobre o valor é <LabeledValue> (ui/labeled-value.tsx)`
      ),
    ...pending
      .filter((entry) => !counts.has(entry.file))
      .map(
        (entry) =>
          `${entry.file}: entrada de PENDING (${entry.reason}) sem arquivo ou que já não escreve a marcação; tire-a da lista`
      ),
    ...pending
      .filter(
        (entry) =>
          counts.has(entry.file) && counts.get(entry.file) !== entry.count
      )
      .map(
        (entry) =>
          `${entry.file}: PENDING diz ${entry.count} e o arquivo escreve ${counts.get(entry.file)}; acerte a conta`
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

describe("rótulo sobre o valor (LabeledValue)", () => {
  it("nenhum arquivo de src/ escreve a marcação à mão e PENDING é exata", () => {
    expect(pendingProblems(PENDING, sources)).toEqual([]);
  });

  it("lê a árvore: a peça existe e os arquivos da lista estão nela", () => {
    const files = new Set(sources.map((entry) => entry.file));
    expect(files.has("src/inventory/inventory-page.tsx")).toBe(true);
    expect(files.has("src/payment-profiles/payment-profile-list.tsx")).toBe(
      true
    );
    for (const entry of PENDING) {
      expect(files.has(entry.file)).toBe(true);
    }
    const piece = readFileSync(join(web, PIECE), "utf8");
    expect(piece).toContain(
      `<dt className="text-muted-foreground text-support">`
    );
    expect(piece).toContain(`"grid min-w-0 content-start gap-0.5"`);
    expect(piece).toContain(`<dd className="[overflow-wrap:anywhere]">`);
  });
});

describe("controle plantado da regra do rótulo", () => {
  const byHand = `<dt className="text-muted-foreground text-support">{label}</dt>`;
  const fresh = "src/x/new.tsx";
  const withConstant = [
    "<dt className={SUPPORT_CLASS}>x</dt>",
    `<dt className={cn(SUPPORT_CLASS, "font-medium")}>x</dt>`,
    `<dt className={cn("font-medium", SUPPORT_CLASS)}>x</dt>`,
    `<dt className={cn("min-w-0", SUPPORT_CLASS, "[overflow-wrap:break-word]")}>x</dt>`,
    `<dt\n  className={cn(\n    "min-w-0",\n    SUPPORT_CLASS\n  )}\n>\n  x\n</dt>`,
    '<dt className={held ? SUPPORT_CLASS : "font-medium"}>x</dt>',
    "<dt className={cn({ a: b }, SUPPORT_CLASS)}>x</dt>",
    '<dt id="x" className={SUPPORT_CLASS}>x</dt>',
    '<dt data-x={y} className="text-muted-foreground text-support">x</dt>',
  ];

  it("reprova a marcação num arquivo novo e nomeia o arquivo", () => {
    const problems = pendingProblems([], [{ file: fresh, text: byHand }]);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain(fresh);
    expect(problems[0]).toContain("<LabeledValue>");
  });

  it("reprova a marcação com quebra de linha depois do <dt", () => {
    expect(
      pendingProblems(
        [],
        [
          {
            file: fresh,
            text: `<dt\n  className="text-muted-foreground text-support"\n>\n  x\n</dt>`,
          },
        ]
      )
    ).toHaveLength(1);
  });

  it("aceita <LabeledValue>, o <dt> com outras classes e a marcação dentro de comentário", () => {
    for (const text of [
      `<LabeledValue label="Saldo">{x}</LabeledValue>`,
      `<dt className="font-medium text-muted-foreground text-support">x</dt>`,
      `<dt className="text-chart-tooltip-muted">x</dt>`,
      `<dt className="opacity-80">x</dt>`,
      `// ${byHand}`,
      `/** ${byHand} */`,
    ]) {
      expect(pendingProblems([], [{ file: fresh, text }])).toEqual([]);
    }
  });

  it("reprova o <dt> só com text-muted-foreground, com e sem quebra de linha", () => {
    for (const text of [
      `<dt className="text-muted-foreground">x</dt>`,
      `<dt\n  className="text-muted-foreground"\n>\n  x\n</dt>`,
    ]) {
      const problems = pendingProblems([], [{ file: fresh, text }]);
      expect(problems).toHaveLength(1);
      expect(problems[0]).toContain(fresh);
    }
  });

  it("reprova o <dt> escrito com SUPPORT_CLASS, sozinha ou dentro de cn(...), com e sem quebra de linha", () => {
    for (const text of withConstant) {
      const problems = pendingProblems([], [{ file: fresh, text }]);
      expect(problems).toHaveLength(1);
      expect(problems[0]).toContain(fresh);
    }
  });

  it("conta cada <dt> com SUPPORT_CLASS ao lado do literal", () => {
    expect(
      handWrittenCount(`${byHand}${withConstant[0]}${withConstant[1]}`)
    ).toBe(3);
  });

  it("aceita SUPPORT_CLASS fora do <dt>, comentada, e o <dt> sem ela", () => {
    for (const text of [
      "<p className={SUPPORT_CLASS}>x</p>",
      `<p className={cn(SUPPORT_CLASS, "m-0")}>x</p>`,
      "<dd className={SUPPORT_CLASS}>x</dd>",
      `<dt className={cn("font-medium", OTHER_CLASS)}>x</dt>`,
      "<dt className={OTHER_SUPPORT_CLASS}>x</dt>",
      "<dt className={SUPPORT_CLASSES}>x</dt>",
      `<dt id="x">x</dt><p className={SUPPORT_CLASS}>y</p>`,
      "// <dt className={SUPPORT_CLASS}>x</dt>",
      `/** <dt className={cn(SUPPORT_CLASS, "m-0")}>x</dt> */`,
    ]) {
      expect(pendingProblems([], [{ file: fresh, text }])).toEqual([]);
    }
  });

  it("só conta SUPPORT_CLASS no valor do className, não em outro atributo do <dt>", () => {
    for (const text of [
      "<dt className={x} title={SUPPORT_CLASS}>x</dt>",
      "<dt title={SUPPORT_CLASS} className={x}>x</dt>",
      "<dt hidden title='a>b' className={x} data-y={SUPPORT_CLASS} />",
      "<dt\n  className={x}\n  aria-label={cn(SUPPORT_CLASS)}\n>\n  x\n</dt>",
      "<dt {...SUPPORT_CLASS} className={x}>x</dt>",
      '<dt title="SUPPORT_CLASS" className="font-medium">x</dt>',
    ]) {
      expect(handWrittenCount(text)).toBe(0);
      expect(pendingProblems([], [{ file: fresh, text }])).toEqual([]);
    }
    for (const text of [
      "<dt className={SUPPORT_CLASS} title={x}>x</dt>",
      "<dt title={x} className={SUPPORT_CLASS}>x</dt>",
      "<dt title={SUPPORT_CLASS} className={cn(SUPPORT_CLASS)}>x</dt>",
      '<dt className={cn("min-w-0", SUPPORT_CLASS)} title={y}>x</dt>',
    ]) {
      expect(handWrittenCount(text)).toBe(1);
    }
  });

  it("lê a tag com chaves em qualquer profundidade, sem deixar de contar", () => {
    const deep = [
      "<dt className={cn({ a: f({ b: g({}) }) }, SUPPORT_CLASS)}>x</dt>",
      "<dt className={cn({ a: f({ b: { c: { d: 1 } } }) }, SUPPORT_CLASS)} title={y}>x</dt>",
      '<dt className={cn({ a: "}" }, SUPPORT_CLASS)}>x</dt>',
      '<dt className={cn({ a: "\\"}" }, SUPPORT_CLASS)}>x</dt>',
      "<dt title={'it\\'s }'} className={SUPPORT_CLASS}>x</dt>",
      "<dt hidden title='a>b' className={SUPPORT_CLASS} />",
      "<dt\n  className={cn(\n    { a: f({ b: g({}) }) },\n    SUPPORT_CLASS\n  )}\n>\n  x\n</dt>",
      "<dt className={x => (x > 1 ? SUPPORT_CLASS : y)}>x</dt>",
    ];
    for (const text of deep) {
      expect(handWrittenCount(text)).toBe(1);
      expect(pendingProblems([], [{ file: fresh, text }])).toHaveLength(1);
    }
    expect(
      handWrittenCount(
        "<dt className={cn({ a: f({ b: g({}) }) }, OTHER)} title={SUPPORT_CLASS}>x</dt>"
      )
    ).toBe(0);
    expect(handWrittenCount(`${deep[0]}${deep[1]}<dt id="x">y</dt>`)).toBe(2);
  });

  it("reprova alto a tag que não consegue ler, com arquivo e linha", () => {
    expect(() =>
      pendingProblems(
        [],
        [
          {
            file: fresh,
            text: "<p>x</p>\n<dt className={cn({ a: 1 }, SUPPORT_CLASS>x</dt>",
          },
        ]
      )
    ).toThrow(`não consegui ler a tag em ${fresh}:2`);
    expect(() =>
      pendingProblems([], [{ file: fresh, text: '<dt className="x>y</dt>' }])
    ).toThrow(`não consegui ler a tag em ${fresh}:1`);
    expect(() => handWrittenCount("<dt")).toThrow("não consegui ler a tag");
  });

  it("aceita a marcação em ui/, na galeria, no laboratório e em server/", () => {
    for (const file of [
      PIECE,
      "src/ui-gallery/ui-gallery.tsx",
      "src/offline-poc/outbox-lab.tsx",
      "src/server/page.tsx",
    ]) {
      expect(pendingProblems([], [{ file, text: byHand }])).toEqual([]);
    }
  });

  it("reprova a entrada de um arquivo que já migrou e a de um que não existe mais", () => {
    const entry = [{ file: fresh, count: 1, reason: "r" }];
    expect(
      pendingProblems(entry, [{ file: fresh, text: "<LabeledValue />" }])
    ).toHaveLength(1);
    expect(pendingProblems(entry, [])).toHaveLength(1);
  });

  it("reprova a entrada com outra conta, para mais e para menos", () => {
    const twice = `${byHand}${byHand}`;
    expect(
      pendingProblems(
        [{ file: fresh, count: 1, reason: "r" }],
        [{ file: fresh, text: twice }]
      )
    ).toHaveLength(1);
    expect(
      pendingProblems(
        [{ file: fresh, count: 2, reason: "r" }],
        [{ file: fresh, text: byHand }]
      )
    ).toHaveLength(1);
    expect(
      pendingProblems(
        [{ file: fresh, count: 2, reason: "r" }],
        [{ file: fresh, text: twice }]
      )
    ).toEqual([]);
  });

  it("reprova a entrada sem motivo", () => {
    expect(
      pendingProblems(
        [{ file: fresh, count: 1, reason: " " }],
        [{ file: fresh, text: byHand }]
      )
    ).toHaveLength(1);
  });

  it("reprova a lista fora de ordem ou com repetição", () => {
    const a = { file: "src/x/a.tsx", text: byHand };
    const b = { file: "src/x/b.tsx", text: byHand };
    const entryA = { file: a.file, count: 1, reason: "r" };
    const entryB = { file: b.file, count: 1, reason: "r" };
    expect(pendingProblems([entryB, entryA], [a, b])).toHaveLength(1);
    expect(pendingProblems([entryA, entryA, entryB], [a, b])).toHaveLength(1);
    expect(pendingProblems([entryA, entryB], [a, b])).toEqual([]);
  });
});
