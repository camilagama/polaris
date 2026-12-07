import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  FieldSkeleton,
  LegendFiguresSkeleton,
  LineSkeleton,
  NoteLinesSkeleton,
  SectionHeadSkeleton,
  ShareRowSkeleton,
  SwitchSkeleton,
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

describe("SectionHeadSkeleton", () => {
  const short = renderToStaticMarkup(<SectionHeadSkeleton help="short" />);
  const long = renderToStaticMarkup(<SectionHeadSkeleton help="long" />);

  it("é escondido do leitor de tela e desenha o título de 20 px e a ajuda de 18 px com a barra de 14 px", () => {
    expect(short).toContain('aria-hidden="true"');
    expect(short).toContain('data-slot="section-head-skeleton"');
    expect(short).toContain("gap-0.5");
    expect([...short.matchAll(BARS)].map((match) => match[1])).toEqual([
      "animate-pulse rounded-md bg-muted h-5 w-40",
      "animate-pulse rounded-md bg-muted h-3.5 w-full",
      "animate-pulse rounded-md bg-muted h-3.5 w-1/3",
    ]);
    expect(short).toContain("h-4.5");
  });

  it("a ajuda curta ganha a segunda linha abaixo de 17,9 rem e a longa abaixo de 20,65 rem, da largura do próprio cabeçalho", () => {
    expect(short).toContain("@container");
    expect(short).toContain("@max-[17.9rem]:flex hidden");
    expect(long).toContain("@max-[20.65rem]:flex hidden");
    expect(long).not.toContain("17.9rem");
  });
});

describe("FieldSkeleton", () => {
  const plain = renderToStaticMarkup(<FieldSkeleton />);
  const withAction = renderToStaticMarkup(<FieldSkeleton action />);

  it("é escondido do leitor de tela", () => {
    expect(plain).toContain('aria-hidden="true"');
    expect(plain).toContain('data-slot="field-skeleton"');
  });

  it("desenha o rótulo de 19,25 px com a barra de 14 px e o campo de 32 px, 44 px no toque", () => {
    expect(plain).toContain("h-[1.203125rem]");
    expect(plain).toContain("h-3.5 w-28");
    expect(plain).toContain("h-ctl-md touch:h-11 w-full");
    expect([...plain.matchAll(BARS)]).toHaveLength(2);
  });

  it("só tem o botão que salva quando pedido, abaixo e à direita", () => {
    expect(plain).not.toContain("justify-end");
    expect(plain).not.toContain("h-ctl-sm");
    expect(withAction).toContain("justify-end");
    expect(withAction).toContain("h-ctl-sm w-24");
    expect([...withAction.matchAll(BARS)]).toHaveLength(3);
  });
});

describe("SwitchSkeleton", () => {
  const html = renderToStaticMarkup(<SwitchSkeleton />);

  it("tem a trilha de 36 × 20 px do Switch, 40 × 24 no toque, redonda e sem encolher", () => {
    expect(html).toContain("h-5");
    expect(html).toContain("w-9");
    expect(html).toContain("touch:h-6");
    expect(html).toContain("touch:w-10");
    expect(html).toContain("rounded-full");
    expect(html).toContain("shrink-0");
  });

  it("é escondido do leitor de tela e não cria papel nem nome", () => {
    expect(html).toContain('aria-hidden="true"');
    expect(html).not.toContain("role=");
    expect(html).not.toContain("aria-label");
  });
});
