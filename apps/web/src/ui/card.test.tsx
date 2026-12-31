// @vitest-environment happy-dom
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CardFrame, CardFrameHeader } from "./card";

function draw(hidden: boolean) {
  const html = renderToStaticMarkup(
    <CardFrame>
      <CardFrameHeader {...(hidden ? { "aria-hidden": true } : {})}>
        <h2>Vendas × custos por dia</h2>
      </CardFrameHeader>
    </CardFrame>
  );
  return new DOMParser().parseFromString(html, "text/html").querySelector("h2");
}

describe("CardFrameHeader", () => {
  it("escondido do leitor de tela por quem chama, o título da moldura não é anunciado", () => {
    const heading = draw(true);
    expect(heading?.textContent).toBe("Vendas × custos por dia");
    expect(heading?.closest('[aria-hidden="true"]')).not.toBeNull();
  });

  it("sem o pedido, o título da moldura é anunciado", () => {
    const heading = draw(false);
    expect(heading?.textContent).toBe("Vendas × custos por dia");
    expect(heading?.closest('[aria-hidden="true"]')).toBeNull();
  });
});
