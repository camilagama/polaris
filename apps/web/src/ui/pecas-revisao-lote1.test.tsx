import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import combobox from "./combobox.tsx?raw";
import dropdownMenu from "./dropdown-menu.tsx?raw";
import { EmptyState } from "./empty-state";
import { InputGroup } from "./input-group";
import listBlock from "./list-block.tsx?raw";
import { ReadErrorNotice } from "./read-error-notice";
import select from "./select.tsx?raw";
import { RankingRowSkeleton, RowSkeleton, TotalSkeleton } from "./skeleton";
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

  it("a linha-esqueleto tem o nome de 16 px e o apoio de 14 px, e sem pedido traz o círculo de 36 px e nenhuma barra de valor", () => {
    const row = renderToStaticMarkup(<RowSkeleton />);
    expect(row).toContain("size-9 shrink-0 rounded-full max-[17.5rem]:hidden");
    expect(row.replace("max-[17.5rem]:hidden", "")).not.toContain("hidden");
    expect(row).toContain("h-4 ");
    expect(row).toContain("h-3.5 ");
    expect(row).not.toContain("w-16");
  });

  it("a marca da linha-esqueleto é o círculo, o círculo só a partir de 360 px ou nenhuma", () => {
    const circle = renderToStaticMarkup(<RowSkeleton mark="circle" />);
    expect(circle).toBe(renderToStaticMarkup(<RowSkeleton />));
    const fromWide = renderToStaticMarkup(
      <RowSkeleton mark="circle-from-360" />
    );
    expect(fromWide).toContain(
      "@max-[17.9rem]:hidden hidden size-8 shrink-0 rounded-full min-[22.5rem]:block md:size-9"
    );
    expect(fromWide).toContain("gap-2 md:gap-3");
    expect(circle).toContain("gap-3");
    expect(circle).not.toContain("gap-2");
    const none = renderToStaticMarkup(<RowSkeleton mark="none" />);
    expect(none).not.toContain("size-9");
    expect(none).not.toContain("rounded-full");
    expect(none).toContain("gap-3");
    expect(none).not.toContain("gap-2");
    expect(none.match(/data-slot="skeleton"/g)).toHaveLength(2);
  });

  it("o valor da linha-esqueleto é uma barra de 16 x 64 px depois do texto, e some sem o pedido", () => {
    const withValue = renderToStaticMarkup(<RowSkeleton value />);
    expect(withValue.match(/data-slot="skeleton"/g)).toHaveLength(4);
    expect(withValue).toContain("h-4 w-16 shrink-0");
    expect(withValue).toContain("grid-cols-[minmax(0,1fr)]");
    expect(withValue.indexOf("h-4 w-16 shrink-0")).toBeGreaterThan(
      withValue.indexOf("w-56")
    );
    const noMark = renderToStaticMarkup(<RowSkeleton mark="none" value />);
    expect(noMark.match(/data-slot="skeleton"/g)).toHaveLength(3);
    expect(renderToStaticMarkup(<RowSkeleton value={false} />)).not.toContain(
      "w-16"
    );
  });

  it("o esqueleto do total tem a barra da linha do melhor dia, de 24 px, e a do período, de 16 px", () => {
    const markup = renderToStaticMarkup(<TotalSkeleton />);
    expect(markup).toContain("h-6 w-56 max-w-full");
    expect(markup).toContain("h-4 w-24");
  });

  it("a linha-esqueleto do ranking tem 48 px no mínimo, a miniatura de 32 px e a segunda barra do nome só em linha estreita", () => {
    const markup = renderToStaticMarkup(<RankingRowSkeleton />);
    expect(markup).toContain("min-h-12");
    expect(markup).toContain("size-8");
    expect(markup).toContain("@min-[20.75rem]:hidden");
    expect(markup).toContain("h-1.5 w-full");
  });

  it("o campo e a caixa de várias linhas se preenchem a 15% no escuro", () => {
    expect(renderToStaticMarkup(<InputGroup />)).toContain("dark:bg-input/15");
    expect(renderToStaticMarkup(<Textarea />)).toContain("dark:bg-input/15");
    expect(renderToStaticMarkup(<InputGroup />)).not.toContain(
      "dark:bg-input/30"
    );
  });

  it("item de menu, de select e de lista de sugestão e a linha de lista com botão ou link respondem ao toque por cor", () => {
    expect(dropdownMenu.match(/active:bg-accent/g)).toHaveLength(4);
    expect(select).toContain("active:bg-accent");
    expect(combobox).toContain("active:bg-accent");
    expect(listBlock).toContain("has-[a:active,button:active]:bg-muted/60");
  });
});
