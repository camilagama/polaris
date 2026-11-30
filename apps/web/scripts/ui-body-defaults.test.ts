import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * The `<body>` applies the page typography to every page (`packages/ui/src/theme.css`: `font-sans`,
 * `text-foreground`, `text-sm` and `antialiased`), and the four are inherited. A screen root that writes the four
 * again does nothing and invites the next screen to copy the copy. The rule reads the `.tsx` of `src/` (tests, the
 * gallery, the lab and `server/` left out) and fails on any string that carries the four classes together.
 *
 * What it does not see: a class list built at run time, and the classes split across two strings.
 */
const web = fileURLToPath(new URL("..", import.meta.url));
const SRC = join(web, "src");

const MESSAGE =
  "o `<body>` já aplica a tipografia da página (`packages/ui/src/theme.css`): a raiz da tela não a repete";

/** Files that still repeat the four: each one must still do it, so the list only shrinks. */
const EXCECOES: Readonly<Record<string, { count: number; reason: string }>> = {
  "catalog/public-catalog-page.tsx": {
    count: 1,
    reason: "uma tarefa de catálogo público mexe no arquivo",
  },
  "organization/closed-store-page.tsx": {
    count: 1,
    reason: "uma tarefa da marca em 2 variantes pode mexer no arquivo",
  },
  "sign-in/entry-ui.tsx": {
    count: 1,
    reason:
      "uma tarefa da marca em 2 variantes pode mexer no arquivo; a raiz leva também `min-h-dvh bg-background`",
  },
};

const SOURCE = /\.tsx$/;
const TEST_FILE = /\.test\.tsx$/;
const SKIPPED_DIRS = new Set(["ui-gallery", "offline-poc", "server"]);
const BODY_CLASSES = [
  "font-sans",
  "text-foreground",
  "text-sm",
  "antialiased",
] as const;
const CLASS_RUN = /[^"'`]+/g;
const LINE_COMMENT = /^[ \t]*\/\/[^\n]*/gm;
const BLOCK_COMMENT = /(?<=^|[\s{])\/\*[\s\S]*?\*\//g;

const blank = (part: string) => part.replace(/[^\n]/g, " ");

const hasClass = (run: string, name: string) =>
  new RegExp(`(?<![\\w:/-])${name}(?![\\w-])`).test(run);

/** How many strings of the source carry the four classes together. */
function repeatedBodyDefaults(source: string): number {
  const code = source
    .replace(LINE_COMMENT, blank)
    .replace(BLOCK_COMMENT, blank);
  return (code.match(CLASS_RUN) ?? []).filter((run) =>
    BODY_CLASSES.every((name) => hasClass(run, name))
  ).length;
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      return SKIPPED_DIRS.has(name) ? [] : sourceFiles(path);
    }
    return SOURCE.test(name) && !TEST_FILE.test(name) ? [path] : [];
  });
}

const counts = new Map(
  sourceFiles(SRC).map((path) => [
    relative(SRC, path).split(sep).join("/"),
    repeatedBodyDefaults(readFileSync(path, "utf8")),
  ])
);

describe("tipografia do corpo na raiz da tela", () => {
  it("lê as telas: a varredura não ficou vazia", () => {
    expect(counts.size).toBeGreaterThan(50);
  });

  it("nenhuma tela repete as quatro classes fora de EXCECOES", () => {
    const faults = [...counts]
      .filter(([file, count]) => count > 0 && !(file in EXCECOES))
      .map(([file, count]) => `${file} (${count}): ${MESSAGE}`);
    expect(faults).toEqual([]);
  });

  it("cada entrada de EXCECOES ainda repete as quatro, na conta certa", () => {
    const actual = Object.fromEntries(
      Object.keys(EXCECOES).map((file) => [file, counts.get(file) ?? 0])
    );
    const expected = Object.fromEntries(
      Object.entries(EXCECOES).map(([file, { count }]) => [file, count])
    );
    expect(actual).toEqual(expected);
  });

  it("cada pasta de SKIPPED_DIRS existe em src/", () => {
    for (const name of SKIPPED_DIRS) {
      expect(statSync(join(SRC, name)).isDirectory(), name).toBe(true);
    }
  });

  it("cada entrada de EXCECOES diz o motivo", () => {
    for (const [file, { reason }] of Object.entries(EXCECOES)) {
      expect(reason.trim().length, file).toBeGreaterThan(10);
    }
  });
});

describe("controle plantado da trava", () => {
  it("reprova as quatro juntas, em qualquer ordem, e não as junta entre strings de um cn()", () => {
    expect(
      repeatedBodyDefaults(
        '<div className="grid gap-4 font-sans text-foreground text-sm antialiased" />'
      )
    ).toBe(1);
    expect(
      repeatedBodyDefaults(
        'cn("antialiased text-sm", x ? "bg-background" : "font-sans text-foreground")'
      )
    ).toBe(0);
    expect(
      repeatedBodyDefaults(
        'const A = "antialiased text-sm text-foreground font-sans";'
      )
    ).toBe(1);
  });

  it("deixa passar três das quatro e variantes com prefixo", () => {
    expect(
      repeatedBodyDefaults(
        '<div className="font-sans text-foreground text-sm" />'
      )
    ).toBe(0);
    expect(
      repeatedBodyDefaults(
        '<div className="font-sans text-foreground md:text-sm antialiased" />'
      )
    ).toBe(0);
    expect(
      repeatedBodyDefaults(
        '<div className="font-sans text-foreground text-sm-x antialiased" />'
      )
    ).toBe(0);
  });

  it("não lê comentário", () => {
    expect(
      repeatedBodyDefaults(
        "// font-sans text-foreground text-sm antialiased\nconst a = 1;"
      )
    ).toBe(0);
  });
});
