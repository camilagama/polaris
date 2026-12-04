import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TopProductsBlock } from "./home-figures";
import { LowerBlocks } from "./home-lower-blocks";

const product = (index: number) => ({
  coverAssetId: null,
  deleted: false,
  name: `Produto ${index}`,
  netSales: `${100 - index}.00`,
  productId: `0199c2d0-0000-7000-8000-0000000000${String(index).padStart(2, "0")}`,
  quantity: index,
});

const FEW_LINE = /<p[^>]*data-top-few[^>]*>([^<]*)<\/p>/;

const render = (count: number) =>
  renderToStaticMarkup(
    <TopProductsBlock
      products={Array.from({ length: count }, (_, i) => product(i + 1))}
      salesCount={count}
    />
  );

describe("Mais vendidos com poucos produtos: a linha de apoio no vão", () => {
  it("com um produto diz que só um foi vendido, no singular", () => {
    expect(FEW_LINE.exec(render(1))?.[1]).toBe(
      "Só 1 produto vendido no período."
    );
  });

  it("com dois produtos diz o número, no plural", () => {
    expect(FEW_LINE.exec(render(2))?.[1]).toBe(
      "Só 2 produtos vendidos no período."
    );
  });

  it("com três ou mais a lista enche o cartão e a linha não existe", () => {
    expect(render(3)).not.toContain("data-top-few");
    expect(render(5)).not.toContain("data-top-few");
  });
});

describe("a Meta sozinha na linha de baixo do Início", () => {
  it("só a Meta (sem o Ritmo) mantém a coluna de 2/5; só o Ritmo continua na linha inteira", () => {
    const goalAlone = renderToStaticMarkup(
      <LowerBlocks
        chart={null}
        goal={<section>goal</section>}
        keep={false}
        measure={false}
        ranking={null}
        rhythm={null}
      />
    );
    const rhythmAlone = renderToStaticMarkup(
      <LowerBlocks
        chart={null}
        goal={null}
        keep={false}
        measure={false}
        ranking={null}
        rhythm={<section>rhythm</section>}
      />
    );
    expect(goalAlone).toContain("grid-cols-[minmax(0,2fr)_minmax(0,3fr)]");
    expect(rhythmAlone).not.toContain("grid-cols-[");
  });
});
