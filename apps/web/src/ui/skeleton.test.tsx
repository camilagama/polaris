import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  LineSkeleton,
  MenuRowSkeleton,
  NoteLinesSkeleton,
  ShareRowSkeleton,
} from "./skeleton";

const BOX = /<div[^>]*data-slot="line-skeleton"[^>]*>/;
const BAR = /<div class="([^"]*)" data-slot="skeleton"><\/div>/;

function draw(width?: "fixed" | "two-thirds") {
  const html = renderToStaticMarkup(
    width === undefined ? <LineSkeleton /> : <LineSkeleton width={width} />
  );
  return { bar: BAR.exec(html)?.[1] ?? "", box: BOX.exec(html)?.[0] ?? "" };
}

describe("LineSkeleton", () => {
  it("é escondido do leitor de tela: o bloco avisa a espera uma vez", () => {
    expect(draw().box).toContain('aria-hidden="true"');
  });

  it("tem a caixa de 18 px da linha de apoio e a barra de 14 px dentro", () => {
    const { bar, box } = draw();
    expect(box).toContain("h-4.5");
    expect(box).toContain("flex");
    expect(box).toContain("items-center");
    expect(bar).toContain("h-3.5");
  });

  it("a largura padrão é fixa, de 12 rem", () => {
    expect(draw().bar).toContain("w-48");
    expect(draw("fixed").bar).toContain("w-48");
  });

  it("two-thirds ocupa dois terços da caixa e deixa a largura fixa de fora", () => {
    const { bar } = draw("two-thirds");
    expect(bar).toContain("w-2/3");
    expect(bar).not.toContain("w-48");
  });
});

const BARS = /<div class="([^"]*)" data-slot="skeleton"><\/div>/g;
const WIDTH = /w-\S+/;

describe("NoteLinesSkeleton", () => {
  const html = renderToStaticMarkup(<NoteLinesSkeleton />);

  it("é escondido do leitor de tela: a nota avisa a espera uma vez", () => {
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain('data-slot="note-lines-skeleton"');
  });

  it("desenha três barras de 14 px, de dois terços, metade e um terço, a 8 px uma da outra", () => {
    expect(html).toContain("gap-2");
    const bars = [...html.matchAll(BARS)].map((match) => match[1] ?? "");
    expect(bars).toHaveLength(3);
    expect(bars.every((bar) => bar.includes("h-3.5"))).toBe(true);
    expect(bars.map((bar) => WIDTH.exec(bar)?.[0])).toEqual([
      "w-2/3",
      "w-1/2",
      "w-1/3",
    ]);
  });
});

describe("ShareRowSkeleton", () => {
  const html = renderToStaticMarkup(<ShareRowSkeleton />);

  it("tem a caixa de 44 px da linha de participação, com o respiro dela", () => {
    expect(html).toContain('data-slot="share-row-skeleton"');
    for (const part of ["min-h-11", "gap-1.5", "px-1", "py-2"]) {
      expect(html).toContain(part);
    }
  });

  it("guarda o nome em uma barra de 20 px e a barra de participação em 8 px", () => {
    const bars = [...html.matchAll(BARS)].map((match) => match[1] ?? "");
    expect(bars).toHaveLength(2);
    expect(bars[0]).toContain("h-5");
    expect(bars[0]).toContain("w-2/3");
    expect(bars[1]).toContain("h-2");
    expect(bars[1]).toContain("w-full");
    expect(bars[1]).toContain("rounded-full");
  });
});

describe("MenuRowSkeleton", () => {
  const html = renderToStaticMarkup(<MenuRowSkeleton />);
  const bars = [...html.matchAll(BARS)].map((match) => match[1] ?? "");

  it("põe a barra do nome no começo e o quadrado do menu no fim da linha", () => {
    expect(html).toContain('data-slot="menu-row-skeleton"');
    expect(html).toContain("justify-between");
    expect(bars).toHaveLength(2);
    expect(bars[0]).toContain("h-3.5");
    expect(bars[0]).toContain("w-1/3");
  });

  it("o quadrado do menu tem o tamanho do botão do menu (32 px com mouse, 36 com toque) e não encolhe, e é ele que dá a altura da linha", () => {
    expect(bars[1]).toContain("size-ctl-md");
    expect(bars[1]).toContain("shrink-0");
  });
});
