import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ListBlock } from "./list-block";
import { ListNoResult, ListNoticeBody, NoResultNotice } from "./list-notice";

const SENTENCE = "Nenhum x com “a”.";
const PARAGRAPH = `<p class="text-pretty text-muted-foreground [overflow-wrap:anywhere]" role="status">${SENTENCE}</p>`;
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

describe("NoResultNotice", () => {
  it("centra e afasta a frase de status no corpo do aviso da lista", () => {
    expect(
      renderToStaticMarkup(<NoResultNotice>{SENTENCE}</NoResultNotice>)
    ).toBe(
      `<div class="grid justify-items-center gap-3 text-pretty px-4 text-center">${PARAGRAPH}</div>`
    );
  });
});

describe("ListNoticeBody", () => {
  it("mantém text-pretty no corpo do aviso, para nenhuma palavra ficar sozinha na última linha", () => {
    expect(
      renderToStaticMarkup(<ListNoticeBody>{SENTENCE}</ListNoticeBody>)
    ).toBe(
      `<div class="grid justify-items-center gap-3 text-pretty px-4 text-center">${SENTENCE}</div>`
    );
  });
});
