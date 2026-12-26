import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ListBlock } from "./list-block";

const SHAPES = /data-shape/g;
const HEADER = /<div[^>]*data-list-block-header=""[^>]*>/;
const ROW = /<li[^>]*data-list-block-row=""[^>]*>.*?<\/li>/;

describe("ListBlock: as partes", () => {
  it("sem dizer quantas, a espera desenha três linhas", () => {
    const html = renderToStaticMarkup(
      <ListBlock
        skeleton={<span data-shape="">forma</span>}
        state="loading"
        title="Produtos"
      />
    );
    expect(html.match(SHAPES)).toHaveLength(3);
  });

  it("a linha com ícone desenha o ícone antes do texto", () => {
    const html = renderToStaticMarkup(
      <ListBlock state="rows" title="Aparelhos">
        <ListBlock.Row tile={<svg data-device="phone" />}>
          Celular
        </ListBlock.Row>
      </ListBlock>
    );
    const row = ROW.exec(html)?.[0] ?? "";
    expect(row).toContain('data-device="phone"');
    expect(row.indexOf("data-device")).toBeLessThan(row.indexOf("Celular"));
  });

  it("o cabeçalho de coluna leva o que a tela pede, como o anúncio da seleção", () => {
    const html = renderToStaticMarkup(
      <ListBlock state="rows" title="Despesas">
        <ListBlock.Header aria-live="polite" role="status">
          2 selecionadas
        </ListBlock.Header>
        <ListBlock.Row>Aluguel</ListBlock.Row>
      </ListBlock>
    );
    const header = HEADER.exec(html)?.[0] ?? "";
    expect(header).toContain('role="status"');
    expect(header).toContain('aria-live="polite"');
  });
});
