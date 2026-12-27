// @vitest-environment happy-dom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LegalDocumentView, LegalPage } from "./legal-page";

vi.mock("@/lib/legal-in-force", () => ({
  LEGAL_DOCUMENTS_IN_FORCE: {
    privacy: { effectiveFrom: "2027-03-05", version: 7 },
    terms: { effectiveFrom: "2027-02-01", version: 3 },
  },
}));

const TEXT = [
  "# Título",
  "",
  "Abertura antes das seções.",
  "",
  "## O essencial",
  "",
  "- Um resumo.",
  "",
  "## 1. Dados",
  "",
  "Veja a [Política de Privacidade](/privacidade).",
  "",
  "- Primeiro item",
  "- Segundo item",
  "- Terceiro item",
  "",
  "| Dado | Para quê | Prazo |",
  "| --- | --- | --- |",
  "| Nome | Identificar | 5 anos |",
  "| Telefone | Avisar | 2 anos |",
  "",
  "## 2. Contato",
  "",
  "Fale com o suporte.",
].join("\n");

function renderText() {
  render(<LegalDocumentView document="terms" text={TEXT} />);
}

function section(name: string) {
  return within(screen.getByRole("region", { name }));
}

afterEach(() => {
  cleanup();
});

describe("o texto legal que a pessoa lê", () => {
  it("mostra o parágrafo de abertura, antes do sumário", () => {
    renderText();

    const page = document.body.textContent ?? "";
    expect(screen.getByText("Abertura antes das seções.")).toBeTruthy();
    expect(page.indexOf("Abertura antes das seções.")).toBeLessThan(
      page.indexOf("Sumário")
    );
  });

  it("lista no sumário todas as seções numeradas, pelo título", () => {
    renderText();

    const summary = within(
      screen.getByRole("navigation", { name: "Sumário" })
    ).getAllByRole("link");
    expect(
      summary.map((link) => [link.textContent, link.getAttribute("href")])
    ).toEqual([
      ["1. Dados", "#1-dados"],
      ["2. Contato", "#2-contato"],
    ]);
  });

  it("dá a cada seção e ao essencial o nome do seu título, para o leitor de tela", () => {
    renderText();

    expect(screen.getByRole("region", { name: "1. Dados" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "2. Contato" })).toBeTruthy();
    expect(screen.getByRole("note", { name: "O essencial" })).toBeTruthy();
  });

  it("leva o link do texto à página que ele nomeia, com o nome dado no texto", () => {
    renderText();

    const link = section("1. Dados").getByRole("link", {
      name: "Política de Privacidade",
    });
    expect(link.getAttribute("href")).toBe("/privacidade");
  });

  it("mostra todos os itens de uma lista", () => {
    renderText();

    expect(
      section("1. Dados")
        .getAllByRole("listitem")
        .map((item) => item.textContent)
    ).toEqual(["Primeiro item", "Segundo item", "Terceiro item"]);
  });

  it("mostra todas as linhas da tabela e, em cada célula, o nome da sua coluna", () => {
    renderText();

    const rows = section("1. Dados").getAllByRole("row").slice(1);
    expect(
      rows.map((row) =>
        within(row)
          .getAllByRole("cell")
          .map((cell) => [cell.getAttribute("data-label"), cell.textContent])
      )
    ).toEqual([
      [
        ["Dado", "Nome"],
        ["Para quê", "Identificar"],
        ["Prazo", "5 anos"],
      ],
      [
        ["Dado", "Telefone"],
        ["Para quê", "Avisar"],
        ["Prazo", "2 anos"],
      ],
    ]);
  });
});

describe("a versão no topo da página legal", () => {
  it.each([
    ["terms", "Versão 3. Em vigor desde: 01/02/2027."],
    ["privacy", "Versão 7. Em vigor desde: 05/03/2027."],
  ] as const)("é a do próprio documento (%s)", (document, line) => {
    render(<LegalPage document={document} />);

    expect(screen.getByText(line)).toBeTruthy();
  });
});
