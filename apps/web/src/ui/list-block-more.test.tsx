import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ListBlock } from "./list-block";

const frame = (withMore: boolean) =>
  renderToStaticMarkup(
    <ListBlock count="2 itens" state="rows" title="Itens">
      <ListBlock.Row>um</ListBlock.Row>
      {withMore ? (
        <ListBlock.More>
          <button type="button">Carregar mais</button>
        </ListBlock.More>
      ) : null}
      <ListBlock.Total count="1 item" value="R$ 1,00" />
      <ListBlock.Row>dois</ListBlock.Row>
    </ListBlock>
  );

describe("ListBlock.More", () => {
  it("fica depois das linhas e antes do total, mesmo declarado entre elas", () => {
    const html = frame(true);
    expect(html.indexOf("dois")).toBeLessThan(
      html.indexOf("data-list-block-more")
    );
    expect(html.indexOf("data-list-block-more")).toBeLessThan(
      html.indexOf("data-list-total")
    );
  });

  it("centraliza o botão e o abre na largura toda no celular", () => {
    const html = frame(true);
    const more = html.slice(html.indexOf("data-list-block-more") - 200);
    expect(more).toContain("justify-center");
    expect(more).toContain("max-md:*:w-full");
  });

  it("não desenha nada sem o botão", () => {
    expect(frame(false)).not.toContain("data-list-block-more");
  });
});
