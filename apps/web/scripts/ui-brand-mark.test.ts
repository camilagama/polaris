import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * The brand mark (an "i" whose dot is the mark color) is drawn in one place, `ui/logo.tsx`, and every screen writes
 * `<Brand variant="compact" | "large" />`, the mark beside the name. The rule reads the `.tsx` of `src/` (tests, the
 * gallery, the offline lab and `server/` excluded) and fails on `var(--mark)`, `fill-(--mark)` or `stroke-(--mark)`
 * in any file but the piece, which is how a second copy of the dot was drawn, and on a `<Logo` written outside the
 * piece, which is how the size and the space beside the name drifted from one screen to another. `bg-mark` and
 * `text-mark` are the "where you are" marker, another use, and are not read.
 */
const web = fileURLToPath(new URL("..", import.meta.url));
const SRC = join(web, "src");

const PIECE = "src/ui/logo.tsx";

const TSX = /\.tsx$/;
const TEST_FILE = /\.test\.tsx$/;
const EXCLUDED_DIRS = ["ui-gallery", "offline-poc", "server"];
const COMMENT = /\/\*[\s\S]*?\*\/|(?:^|\s)\/\/[^\n]*/gm;
const DRAWS_DOT =
  /var\(\s*--mark\s*[,)]|(?:fill|stroke)-\(--mark\)|(?:fill|stroke)-mark\b/;
const WRITES_LOGO = /<Logo(?![A-Za-z0-9_])/;

const blankComments = (text: string) =>
  text.replace(COMMENT, (part) => part.replace(/[^\n]/g, " "));

/** True when the source paints with the mark color through the variable, as the dot of the mark does. */
export function drawsMarkDot(source: string): boolean {
  return DRAWS_DOT.test(blankComments(source));
}

/** True when the source writes the bare mark as `<Logo`, which only the piece does. */
export function writesLogo(source: string): boolean {
  return WRITES_LOGO.test(blankComments(source));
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

/** The files that draw the dot of the mark, the piece itself excepted, each with the message that names the fix. */
export function brandMarkProblems(
  entries: readonly { file: string; text: string }[]
): string[] {
  return entries.flatMap((entry) => {
    if (entry.file === PIECE) {
      return [];
    }
    const problems: string[] = [];
    if (drawsMarkDot(entry.text)) {
      problems.push(
        `${entry.file}: o ponto da marca é desenhado só em \`ui/logo.tsx\`: use \`<Brand variant="compact" />\` ou \`<Brand variant="large" />\``
      );
    }
    if (writesLogo(entry.text)) {
      problems.push(
        `${entry.file}: a marca se escreve com \`<Brand variant="compact" />\` ou \`<Brand variant="large" />\` (\`ui/logo.tsx\`), não com \`<Logo\``
      );
    }
    return problems;
  });
}

const OLD_BRAND_MARK = `function BrandMark() {
  return (
    <svg aria-hidden="true" className="size-6" viewBox="0 0 24 24">
      <rect className="fill-current" height="13" rx="1.2" width="2.4" x="10.8" y="9.2" />
      <circle className="fill-(--mark)" cx="12" cy="4.4" r="2.7" />
    </svg>
  );
}`;

describe("the dot of the brand mark is drawn only in ui/logo.tsx", () => {
  it("reads the production files of src/ and the piece among them", () => {
    expect(sources.length).toBeGreaterThan(100);
    expect(sources.map((entry) => entry.file)).toContain(PIECE);
    expect(sources.map((entry) => entry.file)).not.toContain(
      "src/ui-gallery/ui-gallery.tsx"
    );
  });

  it("finds no file but the piece that paints with the mark variable", () => {
    expect(brandMarkProblems(sources)).toEqual([]);
  });

  it("fails on the old BrandMark copy and names its file", () => {
    expect(
      brandMarkProblems([
        { file: "src/sign-in/entry-ui.tsx", text: OLD_BRAND_MARK },
      ])
    ).toEqual([
      'src/sign-in/entry-ui.tsx: o ponto da marca é desenhado só em `ui/logo.tsx`: use `<Brand variant="compact" />` ou `<Brand variant="large" />`',
    ]);
  });

  it("fails on the variable written as an attribute, as the piece does", () => {
    expect(
      brandMarkProblems([
        {
          file: "src/home/other.tsx",
          text: `<circle fill="var(--mark)" r="2.7" />`,
        },
      ])
    ).toHaveLength(1);
  });

  it("fails on the variable with a fallback or spaces, and on fill-mark", () => {
    const fault = (text: string) =>
      brandMarkProblems([{ file: "src/home/other.tsx", text }]);
    expect(fault(`<circle fill="var(--mark, red)" />`)).toHaveLength(1);
    expect(fault(`<circle fill="var( --mark )" />`)).toHaveLength(1);
    expect(fault(`<circle className="fill-mark" />`)).toHaveLength(1);
  });

  it("fails on the outline alone, in every form the fill has", () => {
    const fault = (text: string) =>
      brandMarkProblems([{ file: "src/home/other.tsx", text }]);
    expect(fault(`<circle className="stroke-(--mark)" />`)).toHaveLength(1);
    expect(fault(`<circle className="stroke-mark" />`)).toHaveLength(1);
    expect(fault(`<circle stroke="var(--mark)" fill="none" />`)).toHaveLength(
      1
    );
  });

  it("fails on a <Logo written outside the piece, with or without props", () => {
    const fault = (text: string) =>
      brandMarkProblems([{ file: "src/home/other.tsx", text }]);
    expect(fault("<Logo />")).toEqual([
      'src/home/other.tsx: a marca se escreve com `<Brand variant="compact" />` ou `<Brand variant="large" />` (`ui/logo.tsx`), não com `<Logo`',
    ]);
    expect(fault(`<Logo className="size-5" />`)).toHaveLength(1);
    expect(fault("<Logo\n  className={x}\n/>")).toHaveLength(1);
  });

  it("does not take another component that starts with Logo, or a comment, for the mark", () => {
    const fault = (text: string) =>
      brandMarkProblems([{ file: "src/home/other.tsx", text }]);
    expect(fault("<LogoutButton />")).toEqual([]);
    expect(fault("<LogoutDialog open />")).toEqual([]);
    expect(fault("// <Logo />\n/* <Logo /> */\nexport const a = 1;")).toEqual(
      []
    );
  });

  it("lets the piece write <Logo", () => {
    expect(brandMarkProblems([{ file: PIECE, text: "<Logo />" }])).toEqual([]);
  });

  it("lets the piece and the where-you-are marker pass", () => {
    expect(
      brandMarkProblems([
        {
          file: PIECE,
          text: `<circle fill="var(--mark)" r="2.7" />`,
        },
        {
          file: "src/shell/app-shell.tsx",
          text: `<span className="size-2 rounded-full bg-mark text-mark" />`,
        },
      ])
    ).toEqual([]);
  });

  it("does not read a comment that mentions the variable", () => {
    expect(
      brandMarkProblems([
        {
          file: "src/home/other.tsx",
          text: "// the dot uses var(--mark)\n/* fill-(--mark) */\nexport const a = 1;",
        },
      ])
    ).toEqual([]);
  });
});
