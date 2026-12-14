import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  CategoryRowSkeleton,
  FieldSkeleton,
  GroupLegendSkeleton,
  ImageRowSkeleton,
  LegendFiguresSkeleton,
  LineSkeleton,
  MenuRowSkeleton,
  MeterRowSkeleton,
  NoteLinesSkeleton,
  ProfileRowSkeleton,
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
const HIDDEN_BARS =
  /<div class="([^"]*)" data-slot="skeleton" aria-hidden="true"><\/div>/g;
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

  it("tem a caixa de 44 px da linha de participação, sem respiro lateral: o texto começa na vertical do título", () => {
    expect(html).toContain('data-slot="share-row-skeleton"');
    for (const part of ["min-h-11", "gap-1.5", "py-2"]) {
      expect(html).toContain(part);
    }
    expect(html).not.toContain(" px-");
  });

  it("guarda o nome em uma barra de 20 px e a barra de participação em 8 px", () => {
    const bars = [...html.matchAll(BARS)].map((match) => match[1] ?? "");
    expect(bars).toHaveLength(3);
    expect(bars[0]).toContain("h-5");
    expect(bars[0]).toContain("w-2/3");
    expect(bars[2]).toContain("h-2");
    expect(bars[2]).toContain("w-full");
    expect(bars[2]).toContain("rounded-full");
  });

  it("acrescenta, só no bloco estreito (abaixo de 20 rem do próprio contêiner), a barra do percentual e do valor sob o nome", () => {
    const bars = [...html.matchAll(BARS)].map((match) => match[1] ?? "");
    const stacked = bars[1] ?? "";
    for (const part of ["@min-[20rem]:hidden", "h-5", "ml-auto", "-mt-1"]) {
      expect(stacked).toContain(part);
    }
  });
});

describe("MeterRowSkeleton", () => {
  const html = renderToStaticMarkup(<MeterRowSkeleton />);

  it("é escondido do leitor de tela, a caixa e cada barra", () => {
    expect(html).toContain('data-slot="meter-row-skeleton"');
    const bars = [...html.matchAll(HIDDEN_BARS)];
    expect(bars).toHaveLength(3);
    expect(html.match(/aria-hidden="true"/g)).toHaveLength(4);
  });

  it("tem o nome e a cifra de 20 px e o medidor de 4 px, a 6 px de espaço abaixo de 640 px", () => {
    const bars = [...html.matchAll(HIDDEN_BARS)].map((match) => match[1] ?? "");
    expect(bars[0]).toContain("h-5");
    expect(bars[1]).toContain("h-5");
    expect(bars[2]).toContain("h-1");
    expect(bars[2]).toContain("col-span-2");
    expect(html).toContain("gap-y-1.5");
  });

  it("a partir de 640 px as três ficam na mesma linha, com o medidor no meio", () => {
    expect(html).toContain("sm:grid-cols-[minmax(0,10rem)_minmax(0,1fr)_7rem]");
    const bars = [...html.matchAll(HIDDEN_BARS)].map((match) => match[1] ?? "");
    expect(bars[0]).toContain("sm:col-start-1");
    expect(bars[2]).toContain("sm:col-start-2");
    expect(bars[1]).toContain("sm:col-start-3");
    for (const bar of bars) {
      expect(bar).toContain("sm:row-start-1");
    }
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

describe("ImageRowSkeleton", () => {
  const html = renderToStaticMarkup(<ImageRowSkeleton />);

  it("é escondido do leitor de tela, a caixa e cada barra", () => {
    expect(html).toContain('data-slot="image-row-skeleton"');
    const bars = [...html.matchAll(HIDDEN_BARS)];
    expect(bars).toHaveLength(3);
    expect(html.match(/aria-hidden="true"/g)).toHaveLength(4);
  });

  it("tem a miniatura de 72 px com o respiro de 12 px da linha da imagem, 96 px no total", () => {
    for (const part of ["grid-cols-[4.5rem_minmax(0,1fr)]", "gap-3", "p-3"]) {
      expect(html).toContain(part);
    }
    const bars = [...html.matchAll(HIDDEN_BARS)].map((match) => match[1] ?? "");
    expect(bars[0]).toContain("size-18");
  });

  it("guarda 104 px (min-h-26) até a linha de 21,125 rem, onde o nome e os botões cabem juntos, e 96 px dali em diante", () => {
    expect(html).toContain("@container");
    expect(html).toContain("grid @min-[21.125rem]:min-h-0 min-h-26");
  });

  it("guarda o nome em uma barra de 20 px e a linha do tamanho em uma de 14 px", () => {
    const bars = [...html.matchAll(HIDDEN_BARS)].map((match) => match[1] ?? "");
    expect(bars[1]).toContain("h-5");
    expect(bars[2]).toContain("h-3.5");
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

describe("CategoryRowSkeleton", () => {
  const html = renderToStaticMarkup(<CategoryRowSkeleton />);
  const bars = [...html.matchAll(BARS)].map((match) => match[1] ?? "");

  it("tem o nome em caixa de 20 px com barra de 14 px, a 4 px da faixa de 20 px do selo e do apoio", () => {
    expect(html).toContain('data-slot="category-row-skeleton"');
    expect(html).toContain('<div class="grid min-w-0 flex-1 gap-1">');
    expect(html.match(/class="flex h-5 items-center/g)).toHaveLength(2);
    expect(bars[0]).toContain("h-3.5");
  });

  it("o selo é uma barra de 20 px e o apoio uma de 14 px", () => {
    expect(bars[1]).toContain("h-5");
    expect(bars[1]).toContain("rounded-full");
    expect(bars[2]).toContain("h-3.5");
  });

  it("termina no quadrado do menu, do tamanho do botão e sem encolher", () => {
    expect(bars).toHaveLength(4);
    expect(bars[3]).toContain("size-ctl-md");
    expect(bars[3]).toContain("shrink-0");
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

  it("a ajuda curta ganha a segunda linha abaixo de 17,9 rem e a longa abaixo de 20,6 rem, da largura do próprio cabeçalho", () => {
    expect(short).toContain("@container");
    expect(short).toContain("@max-[17.9rem]:flex hidden");
    expect(long).toContain("@max-[20.6rem]:flex hidden");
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

describe("FieldSkeleton com dica e caixa alta", () => {
  const hinted = renderToStaticMarkup(<FieldSkeleton hint />);
  const tall = renderToStaticMarkup(<FieldSkeleton hint tall />);
  const plain = renderToStaticMarkup(<FieldSkeleton />);

  it("a dica é a linha de apoio de 18 px sob o campo, dentro do mesmo bloco do rótulo e do campo", () => {
    expect(plain).not.toContain('data-slot="line-skeleton"');
    expect(hinted).toContain('data-slot="line-skeleton"');
    expect(hinted).toContain("h-4.5");
    expect([...hinted.matchAll(BARS)]).toHaveLength(3);
  });

  it("a caixa alta troca o campo de uma linha pela de 3 linhas, 80 px e 90 px no toque", () => {
    expect(tall).toContain("h-20 touch:h-[5.625rem] w-full");
    expect(tall).not.toContain("h-ctl-md");
    expect([...tall.matchAll(BARS)]).toHaveLength(3);
  });

  it("a caixa alta sozinha não traz a linha de dica", () => {
    const alone = renderToStaticMarkup(<FieldSkeleton tall />);
    expect(alone).toContain("h-20 touch:h-[5.625rem]");
    expect(alone).not.toContain('data-slot="line-skeleton"');
    expect([...alone.matchAll(BARS)]).toHaveLength(2);
  });

  it("segue escondido do leitor de tela, com a dica e a caixa alta", () => {
    expect(tall.match(/aria-hidden="true"/g)).toHaveLength(2);
    expect(tall).not.toContain("role=");
    expect(tall).not.toContain("aria-label");
  });
});

describe("GroupLegendSkeleton", () => {
  const html = renderToStaticMarkup(<GroupLegendSkeleton />);

  it("é uma caixa de 20 px com a barra de 14 px e os 6 px de ar da legenda real", () => {
    expect(html).toContain('data-slot="group-legend-skeleton"');
    expect(html).toContain("h-5");
    expect(html).toContain("mb-1.5");
    expect(html).toContain("h-3.5 w-36");
    expect([...html.matchAll(BARS)]).toHaveLength(1);
  });

  it("é escondida do leitor de tela e não cria papel nem nome", () => {
    expect(html).toContain('aria-hidden="true"');
    expect(html).not.toContain("role=");
    expect(html).not.toContain("aria-label");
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

  it("a cabeça de 40 rem em diante junta as colunas à esquerda: a etiqueta fantasma fica ao lado do nome, como a real", () => {
    expect(html).toContain(
      "min-[40rem]:grid-cols-[minmax(0,auto)_max-content]"
    );
    expect(html).toContain("min-[40rem]:justify-start");
  });

  it("toda barra tem a altura escrita na forma, nenhuma fica por conta de quem a usa", () => {
    expect(bars.every((bar) => SIZED.test(bar))).toBe(true);
  });
});
