import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Block, BlockHeader, BlockPanel } from "./block";
import { ListBlock } from "./list-block";

const FRAME_HEADER_CLASS = /class="([^"]*)" data-slot="card-frame-header"/;
const PANEL_CLASS = /class="([^"]*)" data-slot="card-frame-panel"/;
const LIST_HEADING_CLASS = /class="([^"]*border-b[^"]*md:pl-[^"]*)"/;
const OLD_HEADER_PADDING = /md:px-\[calc/;
const LEFT_PADDING = /(?:^|\s)md:pl-\S+/g;

function framed() {
  return renderToStaticMarkup(
    <Block aria-labelledby="titulo">
      <BlockHeader id="titulo" title="Segurança" />
      <BlockPanel>conteúdo</BlockPanel>
    </Block>
  );
}

function listed() {
  return renderToStaticMarkup(
    <ListBlock
      skeleton={<span>forma</span>}
      state="rows"
      title="Aparelhos desta conta"
    >
      <ListBlock.Row>Aparelho</ListBlock.Row>
    </ListBlock>
  );
}

describe("título da moldura na vertical do texto do painel (a partir de 760 px)", () => {
  it("o cabeçalho recua pelo respiro do painel, o mesmo que o painel usa por dentro", () => {
    const html = framed();
    const header = FRAME_HEADER_CLASS.exec(html)?.[1] ?? "";
    const panel = PANEL_CLASS.exec(html)?.[1] ?? "";
    expect(header).toContain("md:pl-(--card-spacing)");
    expect(panel).toContain("md:p-(--card-spacing)");
  });

  it("o cabeçalho não soma a folga da moldura à esquerda, que deixaria o título 4 px antes do painel", () => {
    const header = FRAME_HEADER_CLASS.exec(framed())?.[1] ?? "";
    expect(header).not.toMatch(OLD_HEADER_PADDING);
    expect(header.match(LEFT_PADDING)).toHaveLength(1);
  });

  it("a lista não soma outros 4 px: o título dela fica onde estava", () => {
    const html = listed();
    expect(FRAME_HEADER_CLASS.exec(html)?.[1]).toContain(
      "md:pl-(--card-spacing)"
    );
    const heading = LIST_HEADING_CLASS.exec(html)?.[1] ?? "";
    expect(heading).toContain("md:pl-0");
    expect(heading).not.toContain("md:pl-1");
  });
});
