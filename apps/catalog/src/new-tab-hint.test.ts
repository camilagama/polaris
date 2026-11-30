import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * A link of the public catalog that opens another tab says so to a screen reader: <NewTabHint /> is inside it
 * (the same sentence as the app's link hint). The rule reads the real source of src/ and the control cases prove
 * it fails on a planted link, so a rule that stopped matching would not pass silently.
 */
const root = new URL("../", import.meta.url).pathname;

function listFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    return statSync(path).isDirectory() ? listFiles(path) : [path];
  });
}

const SOURCE_FILE = /\.(?:ts|tsx)$/;
const TEST_OR_TYPES = /\.(?:test|d)\.(?:ts|tsx)$/;
const OPENING_TAG =
  /<(a|Link)\b(?:[^>"'{]|"[^"]*"|'[^']*'|\{(?:[^{}]|\{[^{}]*\})*\})*>/g;
const NEW_TAB =
  /(?<![\w-])target\s*=\s*(?:"_blank"|'_blank'|\{[^{}]*["'`]_blank["'`][^{}]*\})/;
const HINT = /<NewTabHint\s*\/>/;

/** The links (<a> and the router's <Link>) that open another tab, each with whether the hint is among its children. */
function newTabLinks(source: string): { hint: boolean; tag: string }[] {
  return [...source.matchAll(OPENING_TAG)]
    .filter((match) => NEW_TAB.test(match[0]))
    .map((match) => {
      const start = (match.index ?? 0) + match[0].length;
      const end = source.indexOf(`</${match[1]}>`, start);
      const children = end === -1 ? "" : source.slice(start, end);
      return { hint: HINT.test(children), tag: match[0] };
    });
}

describe("the links of the catalog that open another tab", () => {
  const files = listFiles(join(root, "src")).filter(
    (path) =>
      SOURCE_FILE.test(path) &&
      !TEST_OR_TYPES.test(path) &&
      !path.endsWith("routeTree.gen.ts")
  );

  it("has files to look at", () => {
    expect(files.length).toBeGreaterThan(0);
    expect(files.some((path) => path.endsWith("views.tsx"))).toBe(true);
  });

  it("finds the three of today, in views.tsx, each with the hint as a child", () => {
    const found = files.flatMap((path) =>
      newTabLinks(readFileSync(path, "utf8")).map((link) => ({
        file: relative(root, path),
        hint: link.hint,
      }))
    );
    expect(found).toEqual([
      { file: "src/views.tsx", hint: true },
      { file: "src/views.tsx", hint: true },
      { file: "src/views.tsx", hint: true },
    ]);
  });

  it("has no link that opens another tab without the hint", () => {
    const without = files.flatMap((path) =>
      newTabLinks(readFileSync(path, "utf8"))
        .filter((link) => !link.hint)
        .map((link) => `${relative(root, path)}: ${link.tag}`)
    );
    expect(without).toEqual([]);
  });

  it("control: a planted link without the hint is caught, with it passes, a link without target is ignored", () => {
    const bare =
      '<a href={x} rel="noopener noreferrer" target="_blank">Ver</a>';
    expect(newTabLinks(bare)).toEqual([
      {
        hint: false,
        tag: '<a href={x} rel="noopener noreferrer" target="_blank">',
      },
    ]);
    const hinted =
      '<a href={x} rel="noopener noreferrer" target="_blank">Ver <NewTabHint /></a>';
    expect(newTabLinks(hinted).map((link) => link.hint)).toEqual([true]);
    const apart = `<a
      className="btn"
      href={ask}
      rel="noopener noreferrer"
      target="_blank"
    >
      Ver
    </a>`;
    expect(newTabLinks(apart).map((link) => link.hint)).toEqual([false]);
    expect(newTabLinks('<a href="/x" className="btn">ok</a>')).toEqual([]);
  });

  it("control: the hint of a later link does not cover an earlier one", () => {
    const two =
      '<a href="/a" target="_blank">A</a><a href="/b" target="_blank">B <NewTabHint /></a>';
    expect(newTabLinks(two).map((link) => link.hint)).toEqual([false, true]);
  });

  it("control: every spelling of target=_blank is seen, on an <a> or a <Link>", () => {
    const spellings = [
      "target='_blank'",
      'target={"_blank"}',
      'target={open ? "_blank" : undefined}',
      "target={`_blank`}",
    ];
    for (const target of spellings) {
      expect(
        newTabLinks(`<a href={x} ${target}>Ver</a>`).map((l) => l.hint),
        target
      ).toEqual([false]);
      expect(
        newTabLinks(`<Link to="/x" ${target}>Ver</Link>`).map((l) => l.hint),
        target
      ).toEqual([false]);
    }
    expect(
      newTabLinks(
        '<Link to="/x" target="_blank">Ver <NewTabHint /></Link>'
      ).map((l) => l.hint)
    ).toEqual([true]);
  });

  it("control: a > inside braces does not end the tag early, and data-target is not a target", () => {
    expect(
      newTabLinks(
        '<a onClick={() => { go(); }} href={x} target="_blank">Ver</a>'
      ).map((l) => l.hint)
    ).toEqual([false]);
    expect(newTabLinks('<a data-target="_blank" href="/x">Ver</a>')).toEqual(
      []
    );
  });
});
