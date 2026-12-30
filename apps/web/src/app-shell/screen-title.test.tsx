import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { HelpTip } from "@/ui/help-tip";
import { Tabs, TabsContent } from "@/ui/tabs";
import {
  SCREEN_TITLE_CLASS,
  SECTION_TITLE_CLASS,
  ScreenTitle,
  TabPanelScope,
  TitleLine,
} from "./screen-title";

const BACK = { href: "/sales/history", label: "Voltar para o histórico" };
const WORD_ON_SCREEN = />\s*Voltar/;

const PANEL_CLASS = /<div[^>]*role="tabpanel"[^>]*class="([^"]*)"/;
const HEADING_TAG = /<h[12][^>]*>/;
const ACTION_BOX = /<div class="([^"]*)" data-title-actions=""/;

describe("TitleLine with an action that keeps its width", () => {
  const actionBox = (keeps: boolean) => {
    const html = renderToStaticMarkup(
      <TitleLine
        action={<button type="button">Atualizar</button>}
        actionKeepsWidth={keeps}
      >
        <h1>Resultado</h1>
      </TitleLine>
    );
    return ACTION_BOX.exec(html)?.[1] ?? "";
  };

  it("stops the action box from shrinking only when asked", () => {
    expect(actionBox(true)).toContain("min-[47.5rem]:shrink-0");
    expect(actionBox(false)).not.toContain("shrink-0");
  });
});

describe("TitleLine with back", () => {
  it("draws the arrow before the title, as a link named for the list, with no word on screen", () => {
    const html = renderToStaticMarkup(
      <TitleLine back={BACK}>
        <h1>Detalhe da venda</h1>
      </TitleLine>
    );
    expect(html.indexOf("data-back")).toBeLessThan(html.indexOf("<h1"));
    expect(html).toContain('aria-label="Voltar para o histórico"');
    expect(html).toContain('href="/sales/history"');
    expect(html).not.toMatch(WORD_ON_SCREEN);
    expect(html).toContain('aria-hidden="true"');
  });

  it("centers the arrow on the title unless the line asks for it on the first line", () => {
    const centered = renderToStaticMarkup(
      <TitleLine back={BACK}>
        <h1>Detalhe da venda</h1>
      </TitleLine>
    );
    expect(centered).toContain("items-center");
    expect(centered).not.toContain("items-start");
    const first = renderToStaticMarkup(
      <TitleLine arrowOnFirstLine back={BACK}>
        <h1>Detalhe da venda</h1>
      </TitleLine>
    );
    expect(first).toContain("items-start");
  });

  it("draws nothing before the title without it", () => {
    const html = renderToStaticMarkup(
      <TitleLine>
        <h1>Produtos</h1>
      </TitleLine>
    );
    expect(html).not.toContain("data-back");
  });

  it("keeps the action after the title, so the arrow is the first control and the action the one after the title", () => {
    const html = renderToStaticMarkup(
      <TitleLine action={<button type="button">Novo</button>} back={BACK}>
        <h1>Detalhe</h1>
      </TitleLine>
    );
    expect(html.indexOf("data-back")).toBeLessThan(html.indexOf("<h1"));
    expect(html.indexOf("<h1")).toBeLessThan(html.indexOf("<button"));
  });
});

const TITLE_LAST_IN_LINE =
  /^<div class="[^"]*" data-title-line=""><h2\b[^>]*>Assinatura<\/h2><\/div>$/;

const OPENING_TAG = /<(h[12])\s+class="([^"]*)"/;

function titleTag(html: string) {
  const match = OPENING_TAG.exec(html);
  return { classes: (match?.[2] ?? "").split(" "), tag: match?.[1] };
}

describe("ScreenTitle", () => {
  it("fora de aba é o h1 da página, em text-title, e nunca fica só para o leitor de tela, mesmo com tabNamesIt", () => {
    const { classes, tag } = titleTag(
      renderToStaticMarkup(
        <TitleLine tabNamesIt>
          <ScreenTitle>Assinatura</ScreenTitle>
        </TitleLine>
      )
    );
    expect(tag).toBe("h1");
    expect(classes).toContain("text-title");
    expect(classes).not.toContain("text-section");
    expect(classes).not.toContain("sr-only");
  });

  it("em aba é um h2 de seção, em text-section, desenhado quando a aba não diz o nome da tela", () => {
    const { classes, tag } = titleTag(
      renderToStaticMarkup(
        <TabPanelScope>
          <ScreenTitle>Metas</ScreenTitle>
        </TabPanelScope>
      )
    );
    expect(tag).toBe("h2");
    expect(classes).toContain("text-section");
    expect(classes).not.toContain("text-title");
    expect(classes).not.toContain("sr-only");
  });

  it("em aba o título fica só para o leitor de tela quando a aba já o diz", () => {
    const { classes, tag } = titleTag(
      renderToStaticMarkup(
        <TabPanelScope>
          <TitleLine tabNamesIt>
            <ScreenTitle>Assinatura</ScreenTitle>
          </TitleLine>
        </TabPanelScope>
      )
    );
    expect(tag).toBe("h2");
    expect(classes).toContain("text-section");
    expect(classes).toContain("sr-only");
  });

  it("soma a className do chamador sem tirar o sr-only nem o tamanho do título", () => {
    const hidden = titleTag(
      renderToStaticMarkup(
        <TabPanelScope>
          <TitleLine tabNamesIt>
            <ScreenTitle className="mb-2">Assinatura</ScreenTitle>
          </TitleLine>
        </TabPanelScope>
      )
    );
    expect(hidden.classes).toEqual(
      expect.arrayContaining(["text-section", "sr-only", "mb-2"])
    );
    const standalone = titleTag(
      renderToStaticMarkup(<ScreenTitle className="mb-2">Produtos</ScreenTitle>)
    );
    expect(standalone.classes).toEqual(
      expect.arrayContaining(["text-title", "mb-2"])
    );
  });

  it("deixa a palavra única quebrar na coluna, no h1 e no h2", () => {
    const h1 = titleTag(
      renderToStaticMarkup(<ScreenTitle>Configurações</ScreenTitle>)
    );
    const h2 = titleTag(
      renderToStaticMarkup(
        <TabPanelScope>
          <ScreenTitle>Configurações</ScreenTitle>
        </TabPanelScope>
      )
    );
    expect(h1.tag).toBe("h1");
    expect(h2.tag).toBe("h2");
    for (const { classes } of [h1, h2]) {
      expect(classes).toEqual(
        expect.arrayContaining(["min-w-0", "[overflow-wrap:anywhere]"])
      );
    }
  });

  it("a classe exportada do título hifeniza e quebra por letra só em último caso, e é a que o ScreenTitle usa", () => {
    for (const exported of [SCREEN_TITLE_CLASS, SECTION_TITLE_CLASS]) {
      expect(exported.split(" ")).toEqual(
        expect.arrayContaining(["hyphens-auto", "[overflow-wrap:anywhere]"])
      );
    }
    expect(
      titleTag(renderToStaticMarkup(<ScreenTitle>Produtos</ScreenTitle>))
        .classes
    ).toEqual(SCREEN_TITLE_CLASS.split(" "));
    expect(
      titleTag(
        renderToStaticMarkup(
          <TabPanelScope>
            <ScreenTitle>Metas</ScreenTitle>
          </TabPanelScope>
        )
      ).classes
    ).toEqual(SECTION_TITLE_CLASS.split(" "));
  });

  it("leva o texto como filho, uma só vez, e repassa os atributos ao título", () => {
    const html = renderToStaticMarkup(
      <TabPanelScope>
        <TitleLine tabNamesIt>
          <ScreenTitle id="titulo-assinatura">Assinatura</ScreenTitle>
        </TitleLine>
      </TabPanelScope>
    );
    expect(html.split("Assinatura")).toHaveLength(2);
    expect(html).toContain('id="titulo-assinatura"');
    expect(html).toMatch(TITLE_LAST_IN_LINE);
  });
});

const LINE_TAG = /<div class="([^"]*)" data-title-line=""/;

function lineClasses(html: string) {
  return (LINE_TAG.exec(html)?.[1] ?? "").split(" ");
}

describe("TitleLine with a title only for a screen reader", () => {
  it("takes no room in the grid of the page when it has no action", () => {
    const classes = lineClasses(
      renderToStaticMarkup(
        <TabPanelScope>
          <TitleLine tabNamesIt>
            <ScreenTitle>Categorias</ScreenTitle>
          </TitleLine>
        </TabPanelScope>
      )
    );
    expect(classes).toEqual(["contents"]);
  });

  it("keeps the height of a control when the title is drawn or when there is an action", () => {
    const drawn = lineClasses(
      renderToStaticMarkup(
        <TitleLine>
          <h2>Seus dados</h2>
        </TitleLine>
      )
    );
    const withAction = lineClasses(
      renderToStaticMarkup(
        <TabPanelScope>
          <TitleLine action={<button type="button">Novo</button>} tabNamesIt>
            <ScreenTitle>Produtos</ScreenTitle>
          </TitleLine>
        </TabPanelScope>
      )
    );
    expect(drawn).toContain("min-[47.5rem]:min-h-ctl-md");
    expect(withAction).toContain("min-[47.5rem]:min-h-ctl-md");
    expect(drawn).not.toContain("contents");
    expect(withAction).not.toContain("contents");
  });
});

const OPEN_TITLE = /<h[12] class="([^"]*)"/;

function screenOf(html: string): { drawn: boolean; lineClasses: string[] } {
  const title = (OPEN_TITLE.exec(html)?.[1] ?? "").split(" ");
  return { drawn: !title.includes("sr-only"), lineClasses: lineClasses(html) };
}

describe("TitleLine decide sozinho se o título é só para o leitor de tela", () => {
  const cases = [
    { inTab: true, tabNamesIt: true },
    { inTab: true, tabNamesIt: false },
    { inTab: false, tabNamesIt: true },
    { inTab: false, tabNamesIt: false },
  ];

  it.each(cases)(
    "em aba: $inTab, a aba diz o nome: $tabNamesIt, a linha some da grade se e só se o título não é desenhado",
    ({ inTab, tabNamesIt }) => {
      const line = (
        <TitleLine tabNamesIt={tabNamesIt}>
          <ScreenTitle>Categorias</ScreenTitle>
        </TitleLine>
      );
      const { drawn, lineClasses: classes } = screenOf(
        renderToStaticMarkup(
          inTab ? <TabPanelScope>{line}</TabPanelScope> : line
        )
      );
      expect(drawn).toBe(!(inTab && tabNamesIt));
      expect(classes.includes("contents")).toBe(!drawn);
    }
  );

  it("com ação a linha segue na grade mesmo com o título só para o leitor de tela", () => {
    const html = renderToStaticMarkup(
      <TabPanelScope>
        <TitleLine action={<button type="button">Novo</button>} tabNamesIt>
          <ScreenTitle>Produtos</ScreenTitle>
        </TitleLine>
      </TabPanelScope>
    );
    expect(screenOf(html).drawn).toBe(false);
    expect(screenOf(html).lineClasses).not.toContain("contents");
  });

  it("tela que pode ter ação, sem ação agora: sem caixa no toque e com a altura do botão a partir de 760 px", () => {
    const html = renderToStaticMarkup(
      <TabPanelScope>
        <TitleLine canHaveAction tabNamesIt>
          <ScreenTitle>Produtos</ScreenTitle>
        </TitleLine>
      </TabPanelScope>
    );
    const { drawn, lineClasses: classes } = screenOf(html);
    expect(drawn).toBe(false);
    expect(classes).toContain("contents");
    expect(classes).not.toContain("grid");
    expect(classes).toContain("min-[47.5rem]:flex");
    expect(classes).toContain("min-[47.5rem]:min-h-ctl-md");
  });

  it("o ScreenTitle não aceita a flag: ela só existe no TitleLine", () => {
    const html = renderToStaticMarkup(
      <TabPanelScope>
        {/* @ts-expect-error a flag é do TitleLine */}
        <ScreenTitle tabNamesIt>Assinatura</ScreenTitle>
      </TabPanelScope>
    );
    expect(titleTag(html).classes).not.toContain("sr-only");
  });
});

const HELP_LINE = /^<div class="flex items-center gap-1">(<h[12]\b[\s\S]*)$/;
const HELP_SLOT = 'data-slot="help-tip"';

const aboutAparelhos = (
  <HelpTip about="Aparelhos">Os aparelhos em que você usa o Polaris.</HelpTip>
);

describe("ScreenTitle com help", () => {
  it("põe o (i) depois do título, na mesma linha, com o espaço de 4 px", () => {
    const html = renderToStaticMarkup(
      <ScreenTitle help={aboutAparelhos}>Aparelhos</ScreenTitle>
    );
    expect(html).toMatch(HELP_LINE);
    expect(html.indexOf("<h1")).toBeLessThan(html.indexOf(HELP_SLOT));
    expect(html.indexOf("Aparelhos</h1>")).toBeLessThan(
      html.indexOf(HELP_SLOT)
    );
    expect(html).toContain('aria-label="Sobre Aparelhos"');
    expect(html.endsWith("</div>")).toBe(true);
    expect(html.split(HELP_SLOT)).toHaveLength(2);
  });

  it("sem help devolve só o título, o mesmo markup de antes", () => {
    const html = renderToStaticMarkup(<ScreenTitle>Aparelhos</ScreenTitle>);
    expect(html).toBe(`<h1 class="${SCREEN_TITLE_CLASS}">Aparelhos</h1>`);
    expect(
      renderToStaticMarkup(
        <ScreenTitle className="focus-ring" id="t" tabIndex={-1}>
          Aparelhos
        </ScreenTitle>
      )
    ).toBe(
      `<h1 class="${SCREEN_TITLE_CLASS} focus-ring" id="t" tabindex="-1">Aparelhos</h1>`
    );
    expect(
      renderToStaticMarkup(
        <TabPanelScope>
          <ScreenTitle>Metas</ScreenTitle>
        </TabPanelScope>
      )
    ).toBe(`<h2 class="${SECTION_TITLE_CLASS}">Metas</h2>`);
    expect(
      renderToStaticMarkup(<ScreenTitle help={null}>Aparelhos</ScreenTitle>)
    ).toBe(`<h1 class="${SCREEN_TITLE_CLASS}">Aparelhos</h1>`);
  });

  it("os atributos e a className vão ao título, não ao embrulho", () => {
    const html = renderToStaticMarkup(
      <ScreenTitle
        className="focus-ring"
        help={aboutAparelhos}
        id="titulo"
        tabIndex={-1}
      >
        Aparelhos
      </ScreenTitle>
    );
    expect(html).toContain(
      `<h1 class="${SCREEN_TITLE_CLASS} focus-ring" id="titulo" tabindex="-1">Aparelhos</h1>`
    );
    expect(html).not.toContain("help=");
  });

  it("em aba que já diz o nome, só o h2 fica para o leitor de tela: o (i) continua à vista", () => {
    const html = renderToStaticMarkup(
      <TabPanelScope>
        <TitleLine tabNamesIt>
          <ScreenTitle help={aboutAparelhos}>Assinatura</ScreenTitle>
        </TitleLine>
      </TabPanelScope>
    );
    const { classes, tag } = titleTag(html);
    expect(tag).toBe("h2");
    expect(classes).toContain("sr-only");
    expect(html.slice(html.indexOf("</h2>"))).not.toContain("sr-only");
    expect(html).toContain('<div class="flex items-center gap-1"><h2');
    expect(html).toContain('aria-label="Sobre Aparelhos"');
  });
});

const HIDDEN_SLOT = "hidden-screen-title";

describe("anel do título que a aba esconde", () => {
  const title = <ScreenTitle tabIndex={-1}>Produtos</ScreenTitle>;
  const h2Of = (node: React.ReactNode) =>
    HEADING_TAG.exec(renderToStaticMarkup(node))?.[0] ?? "";

  it("marca só o título escondido: em aba cuja aba já diz o nome", () => {
    expect(
      h2Of(
        <TabPanelScope>
          <TitleLine tabNamesIt>{title}</TitleLine>
        </TabPanelScope>
      )
    ).toContain(`data-slot="${HIDDEN_SLOT}"`);
  });

  it.each([
    { inTab: true, tabNamesIt: false },
    { inTab: false, tabNamesIt: true },
    { inTab: false, tabNamesIt: false },
  ])(
    "não marca o título que se vê (em aba: $inTab, a aba diz o nome: $tabNamesIt)",
    ({ inTab, tabNamesIt }) => {
      const line = <TitleLine tabNamesIt={tabNamesIt}>{title}</TitleLine>;
      const tag = h2Of(inTab ? <TabPanelScope>{line}</TabPanelScope> : line);
      expect(tag).not.toBe("");
      expect(tag).not.toContain(HIDDEN_SLOT);
    }
  );

  it("o painel da aba desenha o contorno só quando esse título tem o foco do teclado", () => {
    const html = renderToStaticMarkup(
      <Tabs value="produtos">
        <TabsContent value="produtos">conteúdo</TabsContent>
      </Tabs>
    );
    const classes = (PANEL_CLASS.exec(html)?.[1] ?? "").split(" ");
    const when = `has-[[data-slot=${HIDDEN_SLOT}]:focus-visible]`;
    expect(classes).toEqual(
      expect.arrayContaining([
        `${when}:outline-3`,
        `${when}:outline-ring`,
        `${when}:outline-offset-2`,
      ])
    );
  });
});
