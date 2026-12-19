import type { ProductMediaAssetReadModel } from "@polaris/contracts";
import type { ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MediaThumbsFlagProvider } from "../lib/media-thumbs-flag";
import { COVER_NOTICE } from "./media-commands-model";
import { CoverNotice, ProductMediaList } from "./product-media-list";

/**
 * The list of images of the products screen, drawn without a browser: what each row says and which actions are on.
 * The move, the confirmation and the focus that follows are proved in the browser (e2e/product-media-screen.e2e.ts).
 */
const asset = (n: number, variantIds: string[] = []) =>
  ({
    assetId: `0199c2d0-0000-7000-8000-0000000000${10 + n}`,
    byteSize: 300_000 + n * 100_000,
    contentType: "image/webp",
    createdAt: "2026-10-14T12:00:00.000Z",
    height: 800,
    position: n,
    variantIds,
    width: 1000,
  }) satisfies ProductMediaAssetReadModel;

const noop = () => undefined;
const COVER_PARAGRAPH = /<p class="([^"]*)" data-cover-notice="">/;
type Props = ComponentProps<typeof ProductMediaList>;
const base: Props = {
  assets: [asset(0), asset(1, ["a", "b"]), asset(2)],
  busy: false,
  confirm: null,
  onAsk: noop,
  onConfirm: noop,
  onKeep: noop,
  onMove: noop,
  organizationId: "org",
  productName: "Camiseta lisa",
  running: null,
};
const render = (overrides: Partial<Props> = {}) =>
  renderToStaticMarkup(<ProductMediaList {...base} {...overrides} />);

const IMG_TAG = /<img[^>]*>/;
const CONFIRM_TAG = /<div[^>]*role="group"[^>]*>/;
const OFF = ' disabled=""';
/** The tag of the button of an action of an image, as drawn: to say whether it is off. */
function button(markup: string, label: string): string {
  const tag = new RegExp(`<button[^>]*aria-label="${label}"[^>]*>`).exec(
    markup
  );
  if (!tag) {
    throw new Error(`no button ${label}`);
  }
  return tag[0];
}

describe("the list of images of a product", () => {
  it("says only what is missing when there is no image", () => {
    const html = render({ assets: [] });
    expect(html).toContain("Ainda não há imagens neste produto.");
    expect(html).not.toContain("Escolha uma acima");
    expect(html).not.toContain("<li");
  });

  it("shows each image with its position, size and weight in the language of the shop", () => {
    const html = render();
    expect(html).toContain("Imagem 1 de\u00a03");
    expect(html).toContain("Imagem 3 de\u00a03");
    expect(html).toContain("1000 × 800 · 400\u00a0KB");
    expect(html).toContain('alt="Camiseta lisa, imagem 2"');
  });

  it("writes a small image in KB and never as 0,0 MB", () => {
    const small = { ...asset(0), byteSize: 40_000 };
    const html = render({ assets: [small] });
    expect(html).toContain("1000 × 800 · 40\u00a0KB");
    expect(html).not.toContain("0,0 MB");
  });

  it("says how many variants an image has, in the singular and the plural", () => {
    expect(render()).toContain("Associada a 2 variantes");
    expect(render({ assets: [asset(0, ["a"])] })).toContain(
      "Associada a 1 variante<"
    );
  });

  it("only the image with a variant has the 'Associada a' line, and it never says 0", () => {
    const html = render();
    expect(html.match(/Associada a/g)).toHaveLength(1);
    expect(html).not.toContain("Associada a 0");
  });

  it("with no variant linked to any image, no image says 'Associada a'", () => {
    expect(render({ assets: [asset(0), asset(1)] })).not.toContain(
      "Associada a"
    );
  });

  it("turns off the move that leads nowhere, at each end of the list", () => {
    const html = render();
    expect(button(html, "Mover imagem 1 para antes")).toContain(OFF);
    expect(button(html, "Mover imagem 1 para depois")).not.toContain(OFF);
    expect(button(html, "Mover imagem 3 para depois")).toContain(OFF);
    expect(button(html, "Mover imagem 2 para antes")).not.toContain(OFF);
  });

  it("draws the order as two icon buttons and everything else in the menu of the row, never as three outline buttons", () => {
    const html = render({ assets: [asset(0)] });
    expect(html).toContain('aria-label="Mais ações para a imagem 1"');
    for (const label of [
      "Mover imagem 1 para antes",
      "Mover imagem 1 para depois",
    ]) {
      const tag = button(html, label);
      expect(tag).toContain("size-ctl-sm");
      expect(tag).toContain("hover:bg-accent");
      expect(tag).not.toContain("border-border");
    }
    // the menu is closed: Substituir and Remover are items of it, not buttons of the row
    expect(html).not.toContain("Para antes");
    expect(html).not.toContain("Para depois");
    expect(html).not.toContain("<fieldset");
    expect(html).not.toContain('aria-label="Remover imagem 1"');
    expect(html).not.toContain('aria-label="Substituir imagem 1"');
    // the actions are at the end of the header of the item, before the line of the size
    expect(html.indexOf('aria-label="Mover imagem 1 para antes"')).toBeLessThan(
      html.indexOf("1000 × 800")
    );
  });

  it("gives the thumbnail a thin contour of the ink token, so a white photo does not vanish into the card", () => {
    const html = render({ assets: [asset(0)] });
    const tag = IMG_TAG.exec(html)?.[0] ?? "";
    expect(tag).toContain("outline-1");
    expect(tag).toContain("-outline-offset-1");
    expect(tag).toContain("outline-foreground/10");
  });

  it("turns off every action while a command runs", () => {
    const html = render({ busy: true });
    for (const label of [
      "Mover imagem 2 para antes",
      "Mover imagem 2 para depois",
      "Mais ações para a imagem 2",
    ]) {
      expect(button(html, label)).toContain(OFF);
    }
  });

  it("asks again, in the row, before removing, and says what happens", () => {
    const html = render({
      confirm: { assetId: base.assets[1]?.assetId ?? "", kind: "remove" },
    });
    expect(html).toContain('role="group"');
    expect(html).toContain('aria-label="Confirmar remoção de imagem 2"');
    expect(html).not.toContain("alertdialog");
    expect(html).toContain("Remover a imagem 2?");
    expect(html).toContain("As variantes que a usam deixam de mostrá-la.");
    expect(html).toContain("Manter imagem");
    expect(html).toContain("Remover imagem");
    // the row that asks has no actions of its own while it asks
    expect(html).not.toContain('aria-label="Mais ações para a imagem 2"');
    expect(html).not.toContain('aria-label="Mover imagem 2 para depois"');
    // the other rows keep their actions
    expect(html).toContain('aria-label="Mover imagem 1 para depois"');
    expect(html).toContain('aria-label="Mais ações para a imagem 1"');
  });

  it("names the replacement for what it does: the image goes now", () => {
    const html = render({
      confirm: { assetId: base.assets[0]?.assetId ?? "", kind: "replace" },
    });
    expect(html).toContain("Substituir a imagem 1?");
    expect(html).toContain("Remover e escolher outra");
  });

  it("draws the confirmation of removing and of replacing as the inset block in the destructive tone", () => {
    for (const kind of ["remove", "replace"] as const) {
      const html = render({
        confirm: { assetId: base.assets[1]?.assetId ?? "", kind },
      });
      const tag = CONFIRM_TAG.exec(html)?.[0] ?? "";
      expect(tag).toContain('data-slot="inset-block"');
      expect(tag).toContain("ring-destructive/60");
    }
  });

  it("says what the confirmation is doing while it runs", () => {
    const assetId = base.assets[0]?.assetId ?? "";
    expect(
      render({
        busy: true,
        confirm: { assetId, kind: "remove" },
        running: { assetId, kind: "remove" },
      })
    ).toContain("Removendo…");
    expect(
      render({
        busy: true,
        confirm: { assetId, kind: "replace" },
        running: { assetId, kind: "replace" },
      })
    ).toContain("Substituindo…");
  });
});

describe("o selo de capa", () => {
  const COVER_BADGE = /<[^>]*data-cover=""[^>]*>Capa</g;
  const renderOn = () =>
    renderToStaticMarkup(
      <MediaThumbsFlagProvider value>
        <ProductMediaList {...base} />
      </MediaThumbsFlagProvider>
    );

  it("sem a flag, nenhuma imagem tem o selo", () => {
    const html = render();
    expect(html).not.toContain("data-cover");
    expect(html).not.toContain("Capa");
  });

  it("com a flag, só a imagem da posição 1 tem o selo, dentro da linha do título", () => {
    const html = renderOn();
    expect(html.match(COVER_BADGE)).toHaveLength(1);
    const [first, second] = html.split("Imagem 2 de\u00a03");
    expect(first).toContain("Imagem 1 de\u00a03");
    expect(first).toContain('data-cover=""');
    expect(second).not.toContain('data-cover=""');
  });

  it("com a flag e uma imagem só, ela é a capa", () => {
    const html = renderToStaticMarkup(
      <MediaThumbsFlagProvider value>
        <ProductMediaList {...base} assets={[asset(0)]} />
      </MediaThumbsFlagProvider>
    );
    expect(html.match(COVER_BADGE)).toHaveLength(1);
  });

  it("o selo não muda os nomes das ações nem o texto da posição", () => {
    const html = renderOn();
    expect(html).toContain("Imagem 1 de\u00a03");
    expect(button(html, "Mover imagem 1 para depois")).not.toContain(OFF);
  });
});

describe("o aviso da capa atrás da flag", () => {
  it("sem a flag, o aviso não aparece", () => {
    expect(renderToStaticMarkup(<CoverNotice />)).toBe("");
  });

  it("com a flag, o aviso diz onde a capa aparece, inclusive no Estoque", () => {
    const html = renderToStaticMarkup(
      <MediaThumbsFlagProvider value>
        <CoverNotice />
      </MediaThumbsFlagProvider>
    );
    expect(html).toContain("data-cover-notice");
    expect(html).toContain(COVER_NOTICE);
    expect(html).toContain("Produtos, na Venda e no Estoque");
  });

  it("o aviso usa text-pretty para a última linha não ficar com uma palavra só", () => {
    const html = renderToStaticMarkup(
      <MediaThumbsFlagProvider value>
        <CoverNotice />
      </MediaThumbsFlagProvider>
    );
    const classes = html.match(COVER_PARAGRAPH)?.[1]?.split(" ");
    expect(classes).toContain("text-pretty");
    expect(classes).toContain("text-support");
  });
});
