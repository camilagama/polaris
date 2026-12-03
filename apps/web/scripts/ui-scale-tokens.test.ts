import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * The scale of the theme (`packages/ui/src/theme.css`, DESIGN.md "Escala de texto" and "Forma e espaço") has a step for
 * each size the screens use, so a class that writes the value by hand is a step the scale does not have: a text size in
 * rem or px, a corner in rem, a gap of 20 or 10 px (off the 4/8/12/16/24 rhythm) and a subtitle `h3` in 14/500 instead
 * of `text-section`. The rule reads every `.ts` and `.tsx` of `src/` (tests excluded, comments blanked) and the lists of
 * exceptions are empty: a new case is a step in the theme, not an entry here. A control case is planted for each rule.
 */
const SRC = join(fileURLToPath(new URL("..", import.meta.url)), "src");
const SOURCE = /\.tsx?$/;
const TEST_FILE = /\.(?:test|spec)\.tsx?$/;

interface Hit {
  index: number;
  text: string;
}

interface Rule {
  find: (text: string) => Hit[];
  fix: string;
  name: string;
}

const FONT_MEDIUM = /(?<![\w-])font-medium(?![\w-])/;
const WORD_CHAR = /[\w-]/;

const byPattern =
  (pattern: RegExp) =>
  (text: string): Hit[] =>
    [...text.matchAll(pattern)].map((hit) => ({
      index: hit.index,
      text: hit[0],
    }));

/** Index of the character after the string or template literal that opens at `start`; -1 when it never closes. */
function skipQuoted(text: string, start: number): number {
  const quote = text[start];
  let i = start + 1;
  while (i < text.length) {
    const char = text[i];
    if (char === "\\") {
      i += 2;
    } else if (char === quote) {
      return i + 1;
    } else if (quote === "`" && char === "$" && text[i + 1] === "{") {
      i = skipBraced(text, i + 1);
      if (i < 0) {
        return -1;
      }
    } else {
      i += 1;
    }
  }
  return -1;
}

/** Index of the character after the `{…}` that opens at `start`, balancing nested braces and skipping strings. */
function skipBraced(text: string, start: number): number {
  let depth = 0;
  let i = start;
  while (i < text.length) {
    const char = text[i];
    if (char === '"' || char === "'" || char === "`") {
      i = skipQuoted(text, i);
      if (i < 0) {
        return -1;
      }
      continue;
    }
    if (char === "{") {
      depth += 1;
    } else if (char === "}") {
      depth -= 1;
      if (depth === 0) {
        return i + 1;
      }
    }
    i += 1;
  }
  return -1;
}

/** Walks the attributes of the `<h3` at `start` and returns the first `font-medium` in a `className` value. */
function h3FontMedium(text: string, start: number): Hit | null {
  let i = start + "<h3".length;
  while (i < text.length && text[i] !== ">") {
    const char = text[i];
    if (char === "{") {
      i = skipBraced(text, i);
    } else if (char === '"' || char === "'") {
      i = skipQuoted(text, i);
    } else if (
      text.startsWith("className=", i) &&
      !WORD_CHAR.test(text[i - 1] ?? "")
    ) {
      const valueStart = i + "className=".length;
      const first = text[valueStart];
      const end =
        first === "{"
          ? skipBraced(text, valueStart)
          : skipQuoted(text, valueStart);
      if (end < 0) {
        return null;
      }
      const hit = FONT_MEDIUM.exec(text.slice(valueStart, end));
      if (hit) {
        return {
          index: start,
          text: text.slice(start, valueStart + hit.index + hit[0].length),
        };
      }
      i = end;
    } else {
      i += 1;
    }
    if (i < 0) {
      return null;
    }
  }
  return null;
}

const findH3FontMedium = (text: string): Hit[] =>
  [...text.matchAll(/<h3\b/g)].flatMap((open) => {
    const hit = h3FontMedium(text, open.index);
    return hit ? [hit] : [];
  });

const RULES: readonly Rule[] = [
  {
    fix: "use text-micro, text-support, text-sm, text-section, text-reading or the title token",
    name: "tamanho de texto em rem ou px",
    find: byPattern(/(?<![\w-])text-\[(?!0px\])\d*\.?\d+(?:rem|px)\]/g),
  },
  {
    fix: "use rounded-xs, rounded-md, rounded-lg or rounded-xl",
    name: "raio em rem",
    find: byPattern(/(?<![\w-])rounded-\[\d*\.?\d+rem\]/g),
  },
  {
    fix: "use gap-4 or gap-6 (gap-5) and gap-2 or gap-3 (gap-2.5)",
    name: "espaço fora do ritmo 4/8/12/16/24",
    find: byPattern(/(?<![\w-])gap-(?:5|2\.5)(?![\w.-])/g),
  },
  {
    fix: 'use H2_CLASS (text-section) in the h3 that names a section, or a <p className="font-medium"> for a row label',
    name: "h3 em 14/500",
    find: findH3FontMedium,
  },
  {
    fix: "use max-w-form (26,25 rem) or max-w-read (40 rem)",
    name: "largura de coluna em rem solto",
    find: byPattern(/(?<![\w-])max-w-\[(?:26\.25|40)rem\]/g),
  },
];

/** Comments become spaces (newlines stay), so a commented class is not read and the lines keep their numbers. */
const blankComments = (text: string) =>
  text.replace(/\/\*[\s\S]*?\*\/|(?:^|\s)\/\/[^\n]*/gm, (part) =>
    part.replace(/[^\n]/g, " ")
  );

export function breaches(source: string): string[] {
  const text = blankComments(source);
  return RULES.flatMap((rule) =>
    rule.find(text).map((hit) => {
      const line = text.slice(0, hit.index).split("\n").length;
      return `${rule.name}: ${hit.text} (linha ${line}); ${rule.fix}`;
    })
  );
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      return sourceFiles(path);
    }
    return SOURCE.test(name) && !TEST_FILE.test(name) ? [path] : [];
  });
}

const HOLE = String.fromCodePoint(36, 123);

describe("ui scale tokens", () => {
  const files = sourceFiles(SRC);

  it("reads the sources of the app", () => {
    expect(files.length).toBeGreaterThan(200);
  });

  it("no class in src/ writes a size, a corner, a gap or a width the theme has a step for", () => {
    const found = files.flatMap((file) =>
      breaches(readFileSync(file, "utf8")).map(
        (message) => `${relative(SRC, file)}: ${message}`
      )
    );
    expect(found).toEqual([]);
  });

  it("plant: each way to write the value by hand fails", () => {
    const planted = [
      'const a = "text-[0.625rem]";',
      'const b = "touch:text-[13px] rounded-[0.25rem]";',
      'const c = "grid gap-5 touch:gap-2.5";',
      '<h3 className="m-0 font-medium">Pagamento</h3>',
      '<h3 className={cn("m-0 font-medium")}>Pagamento</h3>',
      '<h3 className={clsx("m-0", open && "font-medium")}>Pagamento</h3>',
      `<h3 className={\`m-0 ${HOLE}gap} font-medium\`}>Pagamento</h3>`,
      '<h3\n  id="x"\n  className={cn(\n    "m-0",\n    "md:font-medium"\n  )}\n>Pagamento</h3>',
      '<h3 onClick={() => go()} className={cn("font-medium")}>Pagamento</h3>',
      '<h3 title=\'a "b"\' onClick={() => go()} className="font-medium">Pagamento</h3>',
      '<h3 className={cn("m-0", { "font-medium": x })}>Pagamento</h3>',
      '<h3 className={cn("m-0", a && (b ? "font-medium" : ""))}>Pagamento</h3>',
      '<h3 className={cn("m-0", { a: { b: [c ? "font-medium" : ""] } })}>Pagamento</h3>',
      '<h3 className={cn("}", { "font-medium": x })}>Pagamento</h3>',
      `<h3 className={cn("m-0", { x: \`${HOLE}a ? "{" : "font-medium"}\` })}>Pagamento</h3>`,
      "<h3 className='font-medium'>Pagamento</h3>",
      'const d = "mx-auto max-w-[26.25rem] md:max-w-[40rem]";',
    ].join("\n");
    expect(breaches(planted).map((line) => line.split(":")[0])).toEqual([
      "tamanho de texto em rem ou px",
      "tamanho de texto em rem ou px",
      "raio em rem",
      "espaço fora do ritmo 4/8/12/16/24",
      "espaço fora do ritmo 4/8/12/16/24",
      "h3 em 14/500",
      "h3 em 14/500",
      "h3 em 14/500",
      "h3 em 14/500",
      "h3 em 14/500",
      "h3 em 14/500",
      "h3 em 14/500",
      "h3 em 14/500",
      "h3 em 14/500",
      "h3 em 14/500",
      "h3 em 14/500",
      "h3 em 14/500",
      "h3 em 14/500",
      "largura de coluna em rem solto",
      "largura de coluna em rem solto",
    ]);
  });

  it("plant: the steps of the scale, the axis gaps, the em of a figure and a commented class pass", () => {
    const clean = [
      'const a = "text-micro text-support text-reading rounded-xs rounded-lg";',
      'const b = "gap-1 gap-2 gap-3 gap-4 gap-6 gap-x-5 gap-y-2.5 gap-0.5";',
      'const c = "font-medium text-[0.56em] tracking-normal max-w-form max-w-read";',
      '<h3 className="text-section">Itens</h3>',
      '<h3 className={cn("m-0", H2_CLASS)}>Itens</h3>',
      '<h3 className={clsx(H2_CLASS, open && "m-0")}>Itens</h3>',
      `<h3 className={\`m-0 ${HOLE}H2_CLASS}\`}>Itens</h3>`,
      '<h3 className={cn("m-0")} title="font-medium">Itens</h3>',
      '<h3 onClick={() => go()} className={cn("m-0", H2_CLASS)}>Itens</h3>',
      '<h3 title="className=font-medium" className="text-section">Itens</h3>',
      '<h3 className="m-0">font-medium</h3>',
      '<div className={cn("font-medium")}>Linha</div>',
      "<h3 className={cn(H2_CLASS)}>Itens</h3>",
      '<p className={cn({ "font-medium": x })}>Linha</p>',
      '<h3 className={cn("m-0", { "font-mediumx": x })} title={cn({ "font-medium": x })}>Itens</h3>',
      '<h3 className={cn("}", H2_CLASS)}>Itens</h3><p className={cn("font-medium")}>Linha</p>',
      '<p className="font-medium">Regra</p>',
      '// "gap-5 text-[0.625rem]" in a comment',
      '/* <h3 className="font-medium"> */',
      '<h3 className={cn("m-0)}>Aberto</h3>',
    ].join("\n");
    expect(breaches(clean)).toEqual([]);
  });
});
