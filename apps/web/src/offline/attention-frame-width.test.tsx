import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { AttentionItem } from "./attention";
import { AttentionFrame, AttentionPanel } from "./attention-panel";

const none = () => undefined;
const refused: AttentionItem = {
  actions: ["resubmit", "discard"],
  blocksQueue: true,
  cause: "insufficient_stock",
  code: "insufficient_stock",
  commandId: "0199c2d0-0000-7000-8000-000000000101",
  detail: "O estoque do Polaris não cobre esta venda.",
  kind: "sale",
  redone: false,
  title: "Venda de 2 itens",
};

const ROOT_DIV = /^<div class="([^"]*)"/;
const SPACES = /\s+/;

function rootClasses(markup: string): string[] {
  const root = ROOT_DIV.exec(markup);
  if (root?.[1] === undefined) {
    throw new Error("a raiz da página não é um div com classe");
  }
  return root[1].split(SPACES);
}

describe("a largura da página de Pendências", () => {
  it("a moldura carrega max-w-read, a medida do texto corrido", () => {
    const markup = renderToStaticMarkup(
      <AttentionFrame>
        <p>conteúdo</p>
      </AttentionFrame>
    );
    expect(rootClasses(markup)).toContain("max-w-read");
  });

  it("a lista de registros recusados está dentro da moldura medida", () => {
    const markup = renderToStaticMarkup(
      <AttentionPanel
        onDiscard={none}
        onResubmit={none}
        onSignInAgain={none}
        summary={{ items: [refused], waitingBehind: 0 }}
      />
    );
    const classes = rootClasses(markup);
    expect(classes).toContain("max-w-read");
    expect(markup).toContain('id="attention-title"');
    expect(markup).toContain("data-cause=");
  });
});
