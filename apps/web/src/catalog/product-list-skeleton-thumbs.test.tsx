import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MediaThumbsFlagProvider } from "../lib/media-thumbs-flag";
import { ProductList } from "./product-list";

const noop = () => undefined;

const MARK =
  /data-slot="row-skeleton"[^>]*><div class="([^"]*)" data-slot="skeleton"(?: style="([^"]*)")?/g;

function marks(thumbs: boolean) {
  const html = renderToStaticMarkup(
    <MediaThumbsFlagProvider value={thumbs}>
      <ProductList
        categories={[]}
        count=""
        isLoading
        isOffline={false}
        onArchive={noop}
        onDelete={noop}
        onEdit={noop}
        onManageMedia={noop}
        onManageVariants={noop}
        onRestore={noop}
        pendingAction={null}
        products={[]}
        query=""
        status="active"
        syncStates={new Map()}
        total={0}
      />
    </MediaThumbsFlagProvider>
  );
  return [...html.matchAll(MARK)].map((match) => ({
    classes: (match[1] ?? "").split(" "),
    style: match[2],
  }));
}

describe("o esqueleto da lista de Produtos", () => {
  it("com miniaturas traz o quadrado de 40 px, com o canto da miniatura, em toda largura", () => {
    const rows = marks(true);
    expect(rows).toHaveLength(3);
    for (const { classes, style } of rows) {
      // px, não rem: a caixa da miniatura não cresce com a letra do navegador
      expect(style).toBe("height:40px;width:40px");
      expect(classes).toContain("rounded-md");
      // a margem desconta o respiro que o esqueleto tem a mais que a linha pronta
      expect(classes).toContain("-my-0.5");
      expect(classes).not.toContain("rounded-full");
      expect(classes.join(" ")).not.toContain("hidden");
    }
  });

  it("sem miniaturas traz o círculo de 36 px, que some na janela estreita", () => {
    const rows = marks(false);
    expect(rows).toHaveLength(3);
    for (const { classes, style } of rows) {
      expect(style).toBeUndefined();
      expect(classes).toContain("size-9");
      expect(classes).toContain("rounded-full");
      expect(classes).toContain("max-[17.5rem]:hidden");
    }
  });
});
