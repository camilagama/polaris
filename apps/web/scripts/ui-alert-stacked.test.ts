import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * The body of a notice with the action underneath is `<AlertDescription stacked>` (`ui/alert.tsx`), never the class
 * string written by hand. The rule reads the `.tsx` of `src/` (tests, `ui/`, the gallery, the offline lab and
 * `server/` excluded) and fails on that string in any class, `cn(...)` included, in a file that is not in `PENDING`.
 *
 * `PENDING` is the closed list of the files that still write it by hand, with how many times and why the file is held;
 * it only shrinks. An entry whose file no longer writes it, writes it a different number of times, or is gone fails
 * too, so whoever migrates the file takes the entry off.
 */
const web = fileURLToPath(new URL("..", import.meta.url));
const SRC = join(web, "src");

const PIECE = "src/ui/alert.tsx";
const BY_HAND = "grid justify-items-start gap-2 [&_p:not(:last-child)]:mb-0";

interface Pending {
  count: number;
  file: string;
  reason: string;
}

export const PENDING: readonly Pending[] = [
  {
    count: 1,
    file: "src/inventory/stock-command-panel.tsx",
    reason: "falta migrar (próximo corte do mesmo tipo)",
  },
  {
    count: 1,
    file: "src/inventory/stock-panel-fields.tsx",
    reason: "falta migrar (próximo corte do mesmo tipo)",
  },
  {
    count: 1,
    file: "src/sales/operation-failure-notice.tsx",
    reason: "falta migrar (próximo corte do mesmo tipo)",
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

const blankComments = (text: string) =>
  text.replace(COMMENT, (part) => part.replace(/[^\n]/g, " "));

const isExcluded = (file: string) =>
  EXCLUDED_PREFIXES.some((prefix) => file.startsWith(prefix));

/** How many times the text writes the stacked body class by hand (comments not read). */
export function handWrittenCount(source: string): number {
  return blankComments(source).split(BY_HAND).length - 1;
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

/** What is wrong between the closed list and the files: files off the list that write the class, stale or miscounted entries, empty reasons, order. */
export function pendingProblems(
  pending: readonly Pending[],
  entries: readonly { file: string; text: string }[]
): string[] {
  const counts = new Map(
    entries
      .filter((entry) => !isExcluded(entry.file))
      .map((entry) => [entry.file, handWrittenCount(entry.text)] as const)
      .filter(([, count]) => count > 0)
  );
  const listed = new Set(pending.map((entry) => entry.file));
  const files = pending.map((entry) => entry.file);
  return [
    ...[...counts.keys()]
      .filter((file) => !listed.has(file))
      .map(
        (file) =>
          `${file}: o corpo do aviso com a ação embaixo é <AlertDescription stacked> (ui/alert.tsx)`
      ),
    ...pending
      .filter((entry) => !counts.has(entry.file))
      .map(
        (entry) =>
          `${entry.file}: entrada de PENDING (${entry.reason}) sem arquivo ou que já não escreve a classe; tire-a da lista`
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

describe("corpo de aviso com a ação embaixo (AlertDescription stacked)", () => {
  it("nenhum arquivo de src/ escreve a classe à mão e PENDING é exata", () => {
    expect(pendingProblems(PENDING, sources)).toEqual([]);
  });

  it("lê a árvore: a peça escreve a classe e os arquivos da lista estão nela", () => {
    const files = new Set(sources.map((entry) => entry.file));
    expect(files.has("src/app-shell/closed-store-notice.tsx")).toBe(true);
    for (const entry of PENDING) {
      expect(files.has(entry.file)).toBe(true);
    }
    const piece = readFileSync(join(web, PIECE), "utf8");
    expect(piece).toContain(`"${BY_HAND}"`);
    expect(piece).toContain("stacked && STACKED");
  });
});

describe("controle plantado da regra do corpo empilhado", () => {
  const byHand = `<AlertDescription className="${BY_HAND}">x</AlertDescription>`;
  const fresh = "src/x/new.tsx";

  it("reprova a classe num arquivo novo e nomeia o arquivo", () => {
    const problems = pendingProblems([], [{ file: fresh, text: byHand }]);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain(fresh);
    expect(problems[0]).toContain("<AlertDescription stacked>");
  });

  it("reprova a classe em outro elemento e dentro de cn(...)", () => {
    for (const text of [
      `<div className="${BY_HAND}" />`,
      `<p className={cn("${BY_HAND}", extra)} />`,
      `<div className="p-2 ${BY_HAND} text-sm" />`,
    ]) {
      expect(pendingProblems([], [{ file: fresh, text }])).toHaveLength(1);
    }
  });

  it("aceita <AlertDescription stacked>, a classe sem o mb-0 e a classe dentro de comentário", () => {
    for (const text of [
      "<AlertDescription stacked>x</AlertDescription>",
      `<AlertDescription className="grid justify-items-start gap-2">x</AlertDescription>`,
      `// ${BY_HAND}`,
      `/** ${BY_HAND} */`,
    ]) {
      expect(pendingProblems([], [{ file: fresh, text }])).toEqual([]);
    }
  });

  it("aceita a classe em ui/, na galeria, no laboratório e em server/", () => {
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
    const entry = [{ count: 1, file: fresh, reason: "r" }];
    expect(
      pendingProblems(entry, [
        { file: fresh, text: "<AlertDescription stacked />" },
      ])
    ).toHaveLength(1);
    expect(pendingProblems(entry, [])).toHaveLength(1);
  });

  it("reprova a entrada com outra conta, para mais e para menos", () => {
    const twice = `${byHand}${byHand}`;
    expect(
      pendingProblems(
        [{ count: 1, file: fresh, reason: "r" }],
        [{ file: fresh, text: twice }]
      )
    ).toHaveLength(1);
    expect(
      pendingProblems(
        [{ count: 2, file: fresh, reason: "r" }],
        [{ file: fresh, text: byHand }]
      )
    ).toHaveLength(1);
    expect(
      pendingProblems(
        [{ count: 2, file: fresh, reason: "r" }],
        [{ file: fresh, text: twice }]
      )
    ).toEqual([]);
  });

  it("reprova a entrada sem motivo", () => {
    expect(
      pendingProblems(
        [{ count: 1, file: fresh, reason: " " }],
        [{ file: fresh, text: byHand }]
      )
    ).toHaveLength(1);
  });

  it("reprova a lista fora de ordem ou com repetição", () => {
    const a = { file: "src/x/a.tsx", text: byHand };
    const b = { file: "src/x/b.tsx", text: byHand };
    const entryA = { count: 1, file: a.file, reason: "r" };
    const entryB = { count: 1, file: b.file, reason: "r" };
    expect(pendingProblems([entryB, entryA], [a, b])).toHaveLength(1);
    expect(pendingProblems([entryA, entryA, entryB], [a, b])).toHaveLength(1);
    expect(pendingProblems([entryA, entryB], [a, b])).toEqual([]);
  });
});
