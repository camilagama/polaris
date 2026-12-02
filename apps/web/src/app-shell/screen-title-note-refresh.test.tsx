import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ScreenTitle, TitleLine } from "./screen-title";

describe("TitleLine com apoio", () => {
  it("põe o texto de apoio ao lado do título, na própria linha do título, e não numa linha sua", () => {
    const html = renderToStaticMarkup(
      <TitleLine note={<span>Atualizado às 09:00</span>}>
        <ScreenTitle>Resultado</ScreenTitle>
      </TitleLine>
    );
    expect(html.indexOf("<h1")).toBeLessThan(html.indexOf("data-title-note"));
    expect(html).toContain("Atualizado às 09:00");
    expect(html).toContain("flex-wrap");
    expect(html).toContain("items-baseline");
  });

  it("sem apoio não desenha o parágrafo de apoio", () => {
    const html = renderToStaticMarkup(
      <TitleLine>
        <ScreenTitle>Resultado</ScreenTitle>
      </TitleLine>
    );
    expect(html).not.toContain("data-title-note");
  });

  it("o apoio vem antes da ação, que segue sendo o primeiro controle depois do título", () => {
    const html = renderToStaticMarkup(
      <TitleLine
        action={<button type="button">Período</button>}
        note={<span>Atualizado às 09:00</span>}
      >
        <ScreenTitle>Resultado</ScreenTitle>
      </TitleLine>
    );
    expect(html.indexOf("data-title-note")).toBeLessThan(
      html.indexOf("<button")
    );
  });
});

describe("TitleLine com o ícone de atualizar", () => {
  it("o ícone fica no fim da linha do título, fora da fileira de ações", () => {
    const html = renderToStaticMarkup(
      <TitleLine refresh={<button type="button">Atualizar</button>}>
        <ScreenTitle>Estoque</ScreenTitle>
      </TitleLine>
    );
    expect(html.indexOf("<h1")).toBeLessThan(html.indexOf("<button"));
    expect(html).not.toContain("data-title-actions");
    expect(html).toContain("grid-cols-[minmax(0,1fr)_auto]");
  });

  it("com ação junto, a ação ocupa a linha toda sob o título no celular", () => {
    const html = renderToStaticMarkup(
      <TitleLine
        action={<button type="button">Novo</button>}
        refresh={<button type="button">Atualizar</button>}
      >
        <ScreenTitle>Estoque</ScreenTitle>
      </TitleLine>
    );
    expect(html.indexOf("Atualizar")).toBeLessThan(html.indexOf("Novo"));
    expect(html).toContain("col-span-2");
  });
});
