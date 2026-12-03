import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8");
const theme = read("../../../../packages/ui/src/theme.css");
const card = read("../ui/card.tsx");
const alert = read("../ui/alert.tsx");
const FRAME_CLASS = /function CardFrame\([\s\S]*?cn\(\s*"([^"]*)"/;
const DESTRUCTIVE_CLASS = /destructive:\s*"([^"]*)"/;

function tokenIn(selector: string, name: string) {
  const start = theme.indexOf(`${selector} {`);
  const css = theme.slice(start, theme.indexOf("\n}", start));
  const value = new RegExp(`--${name}:\\s*([^;]+);`).exec(css)?.[1];
  if (start < 0 || value === undefined) {
    throw new Error(`theme.css: --${name} not found in ${selector}`);
  }
  return value;
}

describe("moldura do bloco (--frame)", () => {
  it("no claro a moldura é o --muted de sempre", () => {
    expect(tokenIn(":root", "frame")).toBe(tokenIn(":root", "muted"));
  });

  it("no escuro a moldura tem a luminosidade do fundo da página, e o painel --card fica como a superfície mais clara", () => {
    expect(tokenIn(".dark", "frame")).toBe(tokenIn(".dark", "background"));
    expect(tokenIn(".dark", "frame")).not.toBe(tokenIn(".dark", "muted"));
  });

  it("o CardFrame pinta a moldura com o token, não com --muted", () => {
    const frame = FRAME_CLASS.exec(card)?.[1];
    expect(frame).toBeDefined();
    expect(frame?.split(" ")).toContain("md:bg-frame");
    expect(frame?.split(" ")).not.toContain("md:bg-muted");
  });

  it("o token vira a cor bg-frame no Tailwind", () => {
    expect(theme).toContain("--color-frame: var(--frame);");
  });
});

describe("aviso de erro mais leve (Alert destructive)", () => {
  const destructive = DESTRUCTIVE_CLASS.exec(alert)?.[1] ?? "";

  it("fundo a 6% no claro e 10% no escuro", () => {
    expect(destructive.split(" ")).toContain("bg-destructive/6");
    expect(destructive.split(" ")).toContain("dark:bg-destructive/10");
  });

  it("o título do erro é font-medium, não semibold", () => {
    expect(destructive.split(" ")).toContain(
      "*:data-[slot=alert-title]:font-medium"
    );
  });
});
