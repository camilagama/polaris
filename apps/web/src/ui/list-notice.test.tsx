import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ListBlock } from "./list-block";
import { ListNoResult } from "./list-notice";

const SENTENCE = "Nenhum x com “a”.";
const PARAGRAPH = `<p class="text-muted-foreground" role="status">${SENTENCE}</p>`;
const NOTICE = /<div[^>]*data-list-block-notice=""[^>]*>(.*?)<\/div><\/div>/s;

describe("ListNoResult", () => {
  it("escreve o parágrafo de status com a frase da tela", () => {
    expect(renderToStaticMarkup(<ListNoResult>{SENTENCE}</ListNoResult>)).toBe(
      PARAGRAPH
    );
  });

  it("dentro do ListBlock sem resultado, o parágrafo aparece uma vez, no aviso da lista", () => {
    const html = renderToStaticMarkup(
      <ListBlock
        count="0 itens"
        emptyNotice={<ListNoResult>{SENTENCE}</ListNoResult>}
        skeleton={null}
        state="filtered-empty"
        title="Itens"
      />
    );
    expect(html.split(PARAGRAPH)).toHaveLength(2);
    expect(NOTICE.exec(html)?.[1]).toContain(PARAGRAPH);
  });
});
