import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ELEMENT_BOUNDARY } from "./jsx-element-boundary";

/**
 * Screens outside `ui/` and `app-shell/` do not write their own icon size or their own tint of a tone. The icon scale
 * is 12, 16 and 18 px (18 only in the mobile bar and the tabs, which live in `app-shell/`), so a Lucide icon (`<…Icon`)
 * in a screen never carries `size-[1.125rem]`, `size-[18px]`, `size-4.5`, `size-5` or bigger, and the background of a
 * tone is `bg-warning/10`, the pair the contrast table measures, never a `bg-[color-mix(…)]` the table has no line for.
 * The scan reads every `.tsx` of `src` except tests, `ui/`, `app-shell/`, the gallery, the labs and `server/`. The list
 * of what may keep the old form is exact by file and number of uses; it is empty.
 */
const SRC = fileURLToPath(new URL("../src", import.meta.url));
const TEST_FILE = /\.(?:test|spec)\.tsx?$/;
const OUTSIDE = ["ui", "app-shell", "ui-gallery", "offline-poc", "server"];
const ICON_START = /<(?:[A-Z]\w*)?Icon\b/g;
const SIZE_PROP = /(?<![\w-])size=\{(\d+)\}/g;
const SIZE_CLASS =
  /(?<![\w-])(?:[^\s"'`]*:)?(?:size|h|w)-(\[[^\]\s"'`]+\]|[\d.]+)(?![\w.-])/g;
const COLOR_MIX_BACKGROUND = /(?<![\w-])(?:[^\s"'`]*:)?bg-\[color-mix\(/g;
const BRACKET_SIZE = /^\[(\d*\.?\d+)(px|rem)\]$/;
const PLAIN_SIZE = /^\d*\.?\d+$/;
const ICON_SCALE_MESSAGE =
  "a escala de ícone é 12, 16 e 18 (só barra e abas): use `size-4`, porque sem classe o ícone sai com 24";
const TONE_MESSAGE =
  "o fundo de tom é `bg-warning/10`, o par que o contraste mede";

const PENDENTES: Readonly<Record<string, number>> = {};

function sources(dir: string = SRC, top = true): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      return top && OUTSIDE.includes(entry.name) ? [] : sources(path, false);
    }
    return entry.name.endsWith(".tsx") && !TEST_FILE.test(entry.name)
      ? [path]
      : [];
  });
}

function pixels(value: string): number | null {
  const bracket = BRACKET_SIZE.exec(value);
  if (bracket) {
    return Number(bracket[1]) * (bracket[2] === "rem" ? 16 : 1);
  }
  return PLAIN_SIZE.test(value) ? Number(value) * 4 : null;
}

function iconElements(text: string): string[] {
  return [...text.matchAll(ICON_START)].map((match) => {
    const rest = text.slice(match.index + 1);
    const end = rest.search(ELEMENT_BOUNDARY);
    return end === -1 ? rest : rest.slice(0, end);
  });
}

export function bigIconSizes(text: string): string[] {
  return iconElements(text).flatMap((element) => [
    ...[...element.matchAll(SIZE_CLASS)]
      .filter(([, value = ""]) => (pixels(value) ?? 0) > 16)
      .map(([token]) => token),
    ...[...element.matchAll(SIZE_PROP)]
      .filter(([, value = ""]) => Number(value) > 16)
      .map(([token]) => token),
  ]);
}

export function colorMixBackgrounds(text: string): string[] {
  return [...text.matchAll(COLOR_MIX_BACKGROUND)].map(([token]) => token);
}

function problems(text: string): string[] {
  return [
    ...bigIconSizes(text).map((token) => `${token}: ${ICON_SCALE_MESSAGE}`),
    ...colorMixBackgrounds(text).map((token) => `${token}: ${TONE_MESSAGE}`),
  ];
}

function usesByFile(): Record<string, string[]> {
  const found: Record<string, string[]> = {};
  for (const path of sources()) {
    const list = problems(readFileSync(path, "utf8"));
    if (list.length > 0) {
      found[relative(SRC, path).split(sep).join("/")] = list;
    }
  }
  return found;
}

describe("ícone e fundo de tom nas telas (regra 11 e contraste)", () => {
  it("nenhuma tela escreve ícone acima de 16 px nem bg-[color-mix(", () => {
    const found = usesByFile();
    const counts = Object.fromEntries(
      Object.entries(found).map(([file, list]) => [file, list.length])
    );
    expect(counts, JSON.stringify(found, null, 2)).toEqual(PENDENTES);
  });

  it("a varredura lê as telas e deixa de fora ui/, app-shell/, a galeria, os labs e server/", () => {
    const files = sources().map((path) =>
      relative(SRC, path).split(sep).join("/")
    );
    expect(files).toContain("home/home-attention.tsx");
    for (const file of files) {
      expect(
        OUTSIDE.some((dir) => file.startsWith(`${dir}/`)),
        file
      ).toBe(false);
    }
  });

  it("o controle pega a linha antiga do Início e nomeia a classe", () => {
    const old = `<span className={cn(tone === "warning" ? "bg-[color-mix(in_oklab,var(--warning)_14%,var(--card))] text-warning" : "bg-muted")}><Icon className="size-[1.125rem]" /></span>`;
    expect(problems(old)).toEqual([
      expect.stringContaining("size-[1.125rem]"),
      expect.stringContaining("bg-[color-mix("),
    ]);
    expect(problems(old)[0]).toContain("12, 16 e 18 (só barra e abas)");
    expect(problems(old)[1]).toContain("bg-warning/10");
  });

  it("pega os tamanhos acima de 16 px, com variante, e deixa passar a escala", () => {
    for (const size of [
      "size-[18px]",
      "size-[1.125rem]",
      "size-4.5",
      "size-5",
      "size-6",
      "size-10",
      "md:size-5",
    ]) {
      expect(
        bigIconSizes(`<TagIcon className="${size} shrink-0" />`),
        size
      ).toEqual([size]);
    }
    for (const size of [
      "size-3",
      "size-4",
      "size-[1rem]",
      "size-[12px]",
      "size-[16px]",
      "size-full",
    ]) {
      expect(bigIconSizes(`<TagIcon className="${size}" />`), size).toEqual([]);
    }
    expect(bigIconSizes("<TagIcon />")).toEqual([]);
    expect(bigIconSizes('<TagIcon className="h-5 w-5" />')).toEqual([
      "h-5",
      "w-5",
    ]);
    expect(bigIconSizes("<TagIcon size={20} />")).toEqual(["size={20}"]);
    expect(bigIconSizes("<TagIcon size={16} />")).toEqual([]);
    expect(
      bigIconSizes(
        '<TagIcon className="size-4">x</TagIcon><i className="size-6" />'
      )
    ).toEqual([]);
  });

  it("só olha o elemento do ícone: size-5 num quadrado ou num svg de marca não conta", () => {
    expect(
      bigIconSizes(
        '<span className="grid size-5 place-items-center"><TagIcon className="size-4" /></span>'
      )
    ).toEqual([]);
    expect(
      bigIconSizes('<svg className="size-6" viewBox="0 0 24 24" />')
    ).toEqual([]);
    expect(
      bigIconSizes(
        '<A className="size-6" /><TagIcon className="size-4" /><B className="size-5" />'
      )
    ).toEqual([]);
  });

  it("o > de uma variante ou de uma seta no className do ícone não corta a leitura: o tamanho depois dele é checado", () => {
    for (const before of [
      "[&>path]:fill-current",
      "has-[>svg]:pl-0",
      "[&:has(>svg)]:opacity-50",
    ]) {
      expect(
        bigIconSizes(`<TagIcon className="${before} size-5" />`),
        before
      ).toEqual(["size-5"]);
    }
    expect(
      bigIconSizes(
        '<TagIcon className={cn(f((x) => x) && "text-warning", "size-5")} />'
      )
    ).toEqual(["size-5"]);
    expect(
      bigIconSizes(
        '<TagIcon className="[&>path]:fill-current size-4" /><i className="size-5" />'
      )
    ).toEqual([]);
  });

  it("bg-warning/10 passa; color-mix fora de bg-[…] (valor de gráfico) não conta", () => {
    expect(
      colorMixBackgrounds('className="bg-warning/10 text-warning"')
    ).toEqual([]);
    expect(
      colorMixBackgrounds(
        'track: "color-mix(in oklch, var(--x) 18%, var(--card))"'
      )
    ).toEqual([]);
    expect(
      colorMixBackgrounds('className="md:bg-[color-mix(in_oklab,red_9%,blue)]"')
    ).toEqual(["md:bg-[color-mix("]);
  });

  it("um size-5 e um bg-[color-mix( plantados em ui/, app-shell/ e server/ não são lidos; numa tela são", () => {
    const root = mkdtempSync(join(tmpdir(), "ui-tile-rules-"));
    try {
      const planted = '<TagIcon className="size-5 bg-[color-mix(a,b)]" />';
      for (const dir of ["ui", "app-shell", "server", "home"]) {
        mkdirSync(join(root, dir));
        writeFileSync(join(root, dir, "planted.tsx"), planted);
      }
      writeFileSync(join(root, "ui", "planted.test.tsx"), planted);
      expect(sources(root).map((path) => relative(root, path))).toEqual([
        join("home", "planted.tsx"),
      ]);
    } finally {
      rmSync(root, { force: true, recursive: true });
    }
  });
});
