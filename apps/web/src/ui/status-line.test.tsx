import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { StatusLine } from "./status-line";

describe("StatusLine", () => {
  it("escreve o parágrafo de status apagado, sem id", () => {
    expect(renderToStaticMarkup(<StatusLine>Salvando…</StatusLine>)).toBe(
      '<p class="text-pretty text-muted-foreground [overflow-wrap:anywhere]" role="status">Salvando…</p>'
    );
  });

  it("leva o id quando a tela o dá", () => {
    expect(
      renderToStaticMarkup(<StatusLine id="reconhecimento">Pronto.</StatusLine>)
    ).toBe(
      '<p class="text-pretty text-muted-foreground [overflow-wrap:anywhere]" id="reconhecimento" role="status">Pronto.</p>'
    );
  });

  it("aceita elementos como filhos", () => {
    expect(
      renderToStaticMarkup(
        <StatusLine>
          a <strong>b</strong>
        </StatusLine>
      )
    ).toBe(
      '<p class="text-pretty text-muted-foreground [overflow-wrap:anywhere]" role="status">a <strong>b</strong></p>'
    );
  });
});
