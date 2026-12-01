import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { EmptyState } from "./empty-state";
import { InputGroup } from "./input-group";
import { ReadErrorNotice } from "./read-error-notice";
import { RowSkeleton } from "./skeleton";
import { Textarea } from "./textarea";

const noop = () => undefined;

describe("peças de ui/ da revisão geral de UI, lote 1", () => {
  it("o vazio em cartão e o aviso de erro de leitura não passam de 36 rem; o vazio `bare` segue a caixa em que está", () => {
    expect(renderToStaticMarkup(<EmptyState title="Nada ainda." />)).toContain(
      "max-w-xl"
    );
    expect(
      renderToStaticMarkup(<ReadErrorNotice message="Falhou." onRetry={noop} />)
    ).toContain("max-w-xl");
    expect(
      renderToStaticMarkup(<EmptyState bare title="Nada ainda." />)
    ).not.toContain("max-w-xl");
  });

  it("a linha-esqueleto tem o nome de 16 px, o apoio de 14 px e o círculo de 36 px só quando a linha tem um", () => {
    const withMark = renderToStaticMarkup(<RowSkeleton />);
    expect(withMark).toContain("size-9");
    expect(withMark).toContain("h-4 ");
    expect(withMark).toContain("h-3.5 ");
    expect(renderToStaticMarkup(<RowSkeleton mark={false} />)).not.toContain(
      "size-9"
    );
  });

  it("o campo e a caixa de várias linhas se preenchem a 15% no escuro", () => {
    expect(renderToStaticMarkup(<InputGroup />)).toContain("dark:bg-input/15");
    expect(renderToStaticMarkup(<Textarea />)).toContain("dark:bg-input/15");
    expect(renderToStaticMarkup(<InputGroup />)).not.toContain(
      "dark:bg-input/30"
    );
  });

  it("item de menu, de select e de lista de sugestão e a linha de lista com botão ou link respondem ao toque por cor", () => {
    const source = (name: string) =>
      readFileSync(new URL(`./${name}`, import.meta.url), "utf8");
    expect(source("dropdown-menu.tsx").match(/active:bg-accent/g)).toHaveLength(
      4
    );
    expect(source("select.tsx")).toContain("active:bg-accent");
    expect(source("combobox.tsx")).toContain("active:bg-accent");
    expect(source("list-block.tsx")).toContain(
      "has-[a:active,button:active]:bg-muted/60"
    );
  });
});
