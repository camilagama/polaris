import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ActionStrip } from "./action-strip";

const CLASS = /class="([^"]*)"/;
const SVG_CLASS = /<svg[^>]*class="([^"]*)"/;
const SVG_HIDDEN = /<svg[^>]*aria-hidden="true"/;

describe("ActionStrip", () => {
  it("diz 'Precisa de ação' com o triângulo decorativo e o conteúdo ao lado", () => {
    const html = renderToStaticMarkup(
      <ActionStrip>
        <a href="/estoque">2 sem saldo</a>
      </ActionStrip>
    );
    expect(html).toContain('data-slot="action-strip"');
    expect(html).toContain("Precisa de ação");
    expect(html).toMatch(SVG_HIDDEN);
    expect(html).toContain('<a href="/estoque">2 sem saldo</a>');
    expect(html.indexOf("Precisa de ação")).toBeLessThan(
      html.indexOf("2 sem saldo")
    );
  });

  it("deixa a tela acrescentar classe sem perder a moldura", () => {
    const html = renderToStaticMarkup(
      <ActionStrip className="mt-3">x</ActionStrip>
    );
    const classes = (CLASS.exec(html)?.[1] ?? "").split(" ");
    expect(classes).toEqual(
      expect.arrayContaining(["rounded-lg", "border", "bg-card", "mt-3"])
    );
  });

  it("põe só o nome na linha de base da faixa, para o triângulo não ditar a base do título", () => {
    const html = renderToStaticMarkup(<ActionStrip>x</ActionStrip>);
    expect(html).toContain(
      '<span class="self-baseline">Precisa de ação</span>'
    );
    const svgClass = SVG_CLASS.exec(html)?.[1] ?? "";
    expect(svgClass.split(" ")).toEqual(
      expect.arrayContaining(["self-center", "translate-y-0.5"])
    );
  });
});
