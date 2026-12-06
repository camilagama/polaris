import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LineSkeleton } from "./skeleton";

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
