import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const theme = readFileSync(
  new URL("../../../../packages/ui/src/theme.css", import.meta.url),
  "utf8"
);

type Rgb = [number, number, number];

function block(selector: string) {
  const start = theme.indexOf(`${selector} {`);
  return theme.slice(start, theme.indexOf("\n}", start));
}

function token(css: string, name: string): [number, number, number] {
  const match = new RegExp(
    `--${name}:\\s*oklch\\(\\s*([\\d.]+)\\s+([\\d.]+)\\s+([\\d.]+)\\s*\\)`
  ).exec(css);
  if (!match) {
    throw new Error(`--${name} missing`);
  }
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function luminance([l, c, h]: [number, number, number]) {
  const a = c * Math.cos((h * Math.PI) / 180);
  const b = c * Math.sin((h * Math.PI) / 180);
  const l_ = (l + 0.396_337_777_4 * a + 0.215_803_757_3 * b) ** 3;
  const m_ = (l - 0.105_561_345_8 * a - 0.063_854_172_8 * b) ** 3;
  const s_ = (l - 0.089_484_177_5 * a - 1.291_485_548 * b) ** 3;
  const [r, g, bl] = [
    4.076_741_662_1 * l_ - 3.307_711_591_3 * m_ + 0.230_969_929_2 * s_,
    -1.268_438_004_6 * l_ + 2.609_757_401_1 * m_ - 0.341_319_396_5 * s_,
    -0.004_196_086_3 * l_ - 0.703_418_614_7 * m_ + 1.707_614_701 * s_,
  ].map((v) => Math.min(1, Math.max(0, v))) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
}

const ratio = (a: number, b: number) =>
  (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

const STEPS = [1, 2, 3, 4].map((n) => `heatmap-${n}`);

describe("a rampa do mapa de ritmo (--heatmap-1 a -4)", () => {
  const dark = block(".dark");
  const light = block(":root");

  it("no escuro o 1º tom tem ao menos 3:1 sobre o cartão e a rampa só cresce", () => {
    const card = luminance(token(dark, "card"));
    const ys = STEPS.map((name) => luminance(token(dark, name)));
    expect(ratio(ys[0] as number, card)).toBeGreaterThanOrEqual(3);
    for (let i = 1; i < ys.length; i += 1) {
      expect(ys[i] as number).toBeGreaterThan(ys[i - 1] as number);
    }
  });

  it("no claro a rampa só escurece, e o trilho da Meta continua na rampa de fundo", () => {
    const ys = STEPS.map((name) => luminance(token(light, name)));
    for (let i = 1; i < ys.length; i += 1) {
      expect(ys[i] as number).toBeLessThan(ys[i - 1] as number);
    }
    expect(token(light, "chart-heat-1")).toEqual([0.88, 0.075, 162]);
    expect(token(dark, "chart-heat-1")).toEqual([0.37, 0.07, 162]);
  });

  it("o mapa e a legenda leem a rampa própria, não a do trilho", () => {
    for (const file of [
      "../ui/charts/sales-heatmap.tsx",
      "../home/home-rhythm.tsx",
    ]) {
      const source = readFileSync(new URL(file, import.meta.url), "utf8");
      expect(source, file).not.toContain("--chart-heat");
      expect(source, file).toContain("--heatmap-1");
    }
  });
});
