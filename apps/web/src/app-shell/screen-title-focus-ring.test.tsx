import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { HelpTip } from "@/ui/help-tip";
import { ScreenTitle, TabPanelScope, TitleLine } from "./screen-title";
import { StatePanel } from "./state-panel";

const HEADING_CLASS = /<h[12][^>]*?\sclass="([^"]*)"/;
const HELP_WRAPPER_CLASS = /^<div class="([^"]*)">/;

const headingClasses = (node: React.ReactNode) =>
  (HEADING_CLASS.exec(renderToStaticMarkup(node))?.[1] ?? "").split(" ");

describe("o contorno do título que recebe o foco vem do ScreenTitle", () => {
  it("o h1 com tabIndex leva focus-ring", () => {
    expect(
      headingClasses(<ScreenTitle tabIndex={-1}>Clientes</ScreenTitle>)
    ).toContain("focus-ring");
  });

  it("sem tabIndex o título não muda", () => {
    expect(headingClasses(<ScreenTitle>Seus dados</ScreenTitle>)).not.toContain(
      "focus-ring"
    );
  });

  it("a className da tela fica junto, sem tirar o contorno", () => {
    const classes = headingClasses(
      <ScreenTitle className="mb-2" tabIndex={-1}>
        Início
      </ScreenTitle>
    );
    expect(classes).toContain("focus-ring");
    expect(classes).toContain("mb-2");
  });

  it("com o (i), o contorno é do título, não da linha com o botão", () => {
    const node = (
      <ScreenTitle
        help={<HelpTip about="Estoque">Os saldos da loja.</HelpTip>}
        tabIndex={-1}
      >
        Estoque
      </ScreenTitle>
    );
    expect(headingClasses(node)).toContain("focus-ring");
    expect(
      HELP_WRAPPER_CLASS.exec(renderToStaticMarkup(node))?.[1]
    ).not.toContain("focus-ring");
  });

  it("em aba com o título à vista, o h2 com tabIndex leva focus-ring", () => {
    expect(
      headingClasses(
        <TabPanelScope>
          <ScreenTitle tabIndex={-1}>Assinatura</ScreenTitle>
        </TabPanelScope>
      )
    ).toContain("focus-ring");
  });

  it("escondido porque a aba já diz o nome, o título não leva contorno próprio: o anel é o do painel", () => {
    const node = (
      <TabPanelScope>
        <TitleLine tabNamesIt>
          <ScreenTitle tabIndex={-1}>Produtos</ScreenTitle>
        </TitleLine>
      </TabPanelScope>
    );
    const classes = headingClasses(node);
    expect(classes).toContain("sr-only");
    expect(classes).not.toContain("focus-ring");
    expect(renderToStaticMarkup(node)).toContain(
      'data-slot="hidden-screen-title"'
    );
  });

  it("o título do painel de estado recebe o foco sem contorno", () => {
    const classes = headingClasses(
      <StatePanel tabIndex={-1} title="O Polaris não abriu" titleId="t">
        Texto.
      </StatePanel>
    );
    expect(classes).toContain("outline-none");
    expect(classes).not.toContain("focus-ring");
  });

  it("focusRing={false} não chega ao HTML como atributo", () => {
    const html = renderToStaticMarkup(
      <ScreenTitle focusRing={false} tabIndex={-1}>
        Painel
      </ScreenTitle>
    );
    expect(html.toLowerCase()).not.toContain("focusring");
    expect(html).not.toContain("focus-ring");
  });
});
