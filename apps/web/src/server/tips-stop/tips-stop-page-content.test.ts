import { describe, expect, it } from "vitest";
import { renderTipsStopPage, type TipsStopPageState } from "./tips-stop-page";

/** What the person reads and what the browser is told, written out here and not taken from the module. */

const HEADING = /<div class="heading">(.*?)<\/div>/;
const ACTION = /<(button|a) class="action[^>]*>([^<]*)</;
const STYLE = /<style>([\s\S]*)<\/style>/;
const USED_VARIABLE = /var\((--[a-z-]+)/g;
const DEFINED_VARIABLE = /(--[a-z-]+):/g;

const STATES: TipsStopPageState[] = [
  "confirm",
  "done",
  "invalid",
  "rate_limited",
  "unavailable",
];

describe("the words of each state", () => {
  it.each([
    [
      "confirm",
      "Parar de receber as dicas?",
      "Você deixa de receber os e-mails “Dicas para começar”. Os avisos da sua conta e da cobrança continuam.",
      "Parar de receber",
    ],
    [
      "done",
      "Pronto. Você não recebe mais as dicas.",
      "Se mudar de ideia, ligue de novo em Configurações › Seus dados.",
      "Abrir o Polaris",
    ],
    ["invalid", "Não foi possível abrir este link.", undefined, undefined],
    [
      "rate_limited",
      "Muitos pedidos. Espere alguns minutos.",
      undefined,
      undefined,
    ],
    [
      "unavailable",
      "Não foi possível concluir agora.",
      "Tente novamente em alguns minutos.",
      undefined,
    ],
  ] as const)("%s", (state, title, support, action) => {
    const html = renderTipsStopPage(state);
    const line =
      support === undefined ? "" : `<p class="support">${support}</p>`;

    expect(html.match(HEADING)?.[1]).toBe(`<h1>${title}</h1>${line}`);
    expect(html.match(ACTION)?.[2]).toBe(action);
    expect(html).toContain(`<title>${title} · Polaris</title>`);
    expect(html).toContain("<span>Polaris</span></p>");
  });
});

describe("the document", () => {
  it.each(STATES)(
    "%s is Portuguese, fits the width of a phone and stays out of search engines",
    (state) => {
      const html = renderTipsStopPage(state);

      expect(html).toContain('<html lang="pt-BR">');
      expect(html).toContain(
        '<meta name="viewport" content="width=device-width, initial-scale=1">'
      );
      expect(html).toContain(
        '<meta name="robots" content="noindex, nofollow">'
      );
    }
  );

  it("defines every color and shadow its style block uses", () => {
    const style = renderTipsStopPage("confirm").match(STYLE)?.[1] ?? "";
    const defined = new Set(
      [...style.matchAll(DEFINED_VARIABLE)].map((match) => match[1])
    );
    const used = [...style.matchAll(USED_VARIABLE)].map((match) => match[1]);

    expect(used.length).toBeGreaterThan(0);
    expect(used.filter((name) => !defined.has(name))).toEqual([]);
  });
});
