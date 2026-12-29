// @vitest-environment happy-dom
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BlockHeader } from "./block-header";

const draw = (element: React.ReactElement) =>
  new DOMParser().parseFromString(renderToStaticMarkup(element), "text/html");

describe("a linha do título de um bloco", () => {
  it("com duas ajudas, mostra os dois (i), cada um com o seu nome e na ordem dada", () => {
    const page = draw(
      <BlockHeader
        help={[
          { about: "Vendas", text: "Só as confirmadas." },
          { about: "Meta", text: "Vale para o mês." },
        ]}
        id="titulo"
        title="Vendas e meta"
      />
    );
    expect(
      [...page.querySelectorAll("button")].map((button) =>
        button.getAttribute("aria-label")
      )
    ).toEqual(["Sobre Vendas", "Sobre Meta"]);
  });

  it("o título que não recebe o foco por script fica fora da ordem do Tab", () => {
    const page = draw(<BlockHeader id="titulo" title="Vendas" />);
    const heading = page.querySelector("h2");
    expect(heading?.textContent).toBe("Vendas");
    expect([null, "-1"]).toContain(heading?.getAttribute("tabindex"));
  });
});
