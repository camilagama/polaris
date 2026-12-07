import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  LegendFiguresSkeleton,
  LineSkeleton,
  NoteLinesSkeleton,
  ProfileRowSkeleton,
  ShareRowSkeleton,
  TotalValueSkeleton,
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
const H3 = /(^|\s)h-3(\s|$)/;
const SIZED = /(^|\s)(h|size)-/;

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

describe("TotalValueSkeleton", () => {
  const box = (size?: "summary" | "row") =>
    renderToStaticMarkup(
      size === undefined ? (
        <TotalValueSkeleton />
      ) : (
        <TotalValueSkeleton size={size} />
      )
    );
  const barOf = (html: string) => BAR.exec(html)?.[1] ?? "";

  it("é escondido do leitor de tela e não cria outro status", () => {
    const html = box();
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain('data-slot="total-value-skeleton"');
    expect(html).not.toContain("role=");
  });

  it("summary é uma caixa de 24 px com a barra de 20 px por 112 px", () => {
    const html = box("summary");
    expect(html).toContain("h-6");
    expect(html).toContain("flex");
    expect(html).toContain("items-center");
    expect(barOf(html)).toContain("h-5");
    expect(barOf(html)).toContain("w-28");
  });

  it("row é uma caixa de 20 px com a barra de 16 px na largura da célula, e é o padrão", () => {
    for (const html of [box("row"), box()]) {
      expect(html).toContain("h-5");
      expect(html).not.toContain("h-6");
      expect(barOf(html)).toContain("h-4");
      expect(barOf(html)).toContain("w-full");
    }
  });
});

describe("LegendFiguresSkeleton", () => {
  const html = renderToStaticMarkup(<LegendFiguresSkeleton />);
  const bars = [...html.matchAll(/<div[^>]*>/g)].map((match) => match[0]);

  it("desenha duas barras de 16 px, de 64 e 32 px, direto na linha do item, sem caixa", () => {
    expect(bars).toHaveLength(2);
    expect(html.startsWith("<div")).toBe(true);
    expect(bars[0]).toContain("h-4");
    expect(bars[0]).toContain("w-16");
    expect(bars[1]).toContain("h-4");
    expect(bars[1]).toContain("w-8");
  });

  it("esconde as duas barras do leitor de tela", () => {
    expect(bars.every((bar) => bar.includes('aria-hidden="true"'))).toBe(true);
    expect(html).not.toContain("role=");
  });
});

describe("ProfileRowSkeleton", () => {
  const html = renderToStaticMarkup(<ProfileRowSkeleton />);
  const bars = [...html.matchAll(BARS)].map((match) => match[1] ?? "");

  it("é escondido do leitor de tela: a lista avisa a espera uma vez", () => {
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain('data-slot="profile-row-skeleton"');
    expect(html).not.toContain("role=");
  });

  it("desenha a marca quadrada de 36 px, as barras de 14 e 12 px e o selo de 20 px na cabeça", () => {
    expect(bars[0]).toContain("size-9");
    expect(bars[0]).toContain("rounded-md");
    expect(bars[1]).toContain("h-3.5");
    expect(bars[2]).toMatch(H3);
    expect(bars[3]).toContain("h-5");
    expect(bars[3]).toContain("rounded-full");
  });

  it("guarda uma regra: título de 20 px e três valores de rótulo e valor em caixas de 18 px", () => {
    expect(bars).toHaveLength(4 + 1 + 6);
    expect(html).toContain("border-t");
    expect(html.match(/h-4\.5/g)).toHaveLength(1 + 6);
    expect(html).toContain("min-[30rem]:grid-cols-3");
    expect(html).toContain("min-[40rem]:ml-12");
  });

  it("toda barra tem a altura escrita na forma, nenhuma fica por conta de quem a usa", () => {
    expect(bars.every((bar) => SIZED.test(bar))).toBe(true);
  });
});
